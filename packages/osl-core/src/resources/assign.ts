/**
 * `assign` — gives a respondent one version of a research design and the
 * tasks of that version.
 *
 *   table "claimDesign" { from = file("claim-design.csv") }
 *
 *   assign "claimSets" {
 *     design = claimDesign
 *     when   = S5.value == 1
 *   }
 *
 *   forEach "claimTask" {
 *     over = claimSets.tasks
 *     as   = "task"
 *     maxdiff "priorities" { … set = task … }
 *   }
 *
 * `design` names a declared `table` that holds the design: a `version`
 * column, a `task` column and one row per item or profile shown. The design
 * is built outside the survey; nothing here builds one. A version is chosen
 * by least fill, and a version's count rises when a respondent assigned to it
 * completes the survey. The values in a design must be values the question
 * that shows them declares; whoever fields the survey checks that, because
 * the verifier reads only the survey's own text and never a design file.
 */
import { z } from "zod";
import { ANNOTATION_FIELDS } from "../shared/annotations.ts";
import { expressionField } from "../shared/expression.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import { readNameReference } from "../shared/name-reference.ts";
import {
  arrayType,
  unionType,
  type ValueType,
} from "../expressions/value-types.ts";
import type { OutputContext } from "../expressions/resource-types.ts";
import { defineResource } from "./definition.ts";
import type { TableColumnType, TableResource } from "./table.ts";

/** The columns every design has. */
export const DESIGN_COLUMNS = ["version", "task"] as const;

/** @public */
export const AssignResourceSchema = z.object({
  kind: z.literal("assign"),
  name: IdentifierSchema,
  /** The declared `table` that holds the design, by name. */
  design: IdentifierSchema,
  /** Assigns only respondents for whom this holds; others get no version. */
  when: expressionField("boolean").optional(),
  ...ANNOTATION_FIELDS,
});

/** @public */
export type AssignResource = z.infer<typeof AssignResourceSchema>;

const CELL = z.union([z.string(), z.number(), z.boolean(), z.null()]);

function columnType(type: TableColumnType | undefined): ValueType {
  return type === "text"
    ? "string"
    : type === "number"
      ? "number"
      : type === "boolean"
        ? "boolean"
        : unionType("string", "number", "boolean");
}

function designTable(
  resource: AssignResource,
  ctx: OutputContext,
): TableResource | undefined {
  const table = ctx.resource(resource.design) as { kind?: string } | undefined;
  return table?.kind === "table" ? (table as TableResource) : undefined;
}

/** One row of the design: its declared columns, or columns not known before the survey runs. */
function rowType(resource: AssignResource, ctx: OutputContext): ValueType {
  const columns = designTable(resource, ctx)?.columns;
  if (!columns) return { type: "object", fields: {}, open: true };
  return {
    type: "object",
    fields: Object.fromEntries(
      Object.entries(columns).map(([column, type]) => [
        column,
        unionType(columnType(type), "null"),
      ]),
    ),
  };
}

export const assignKind = defineResource<AssignResource>({
  kind: "assign",
  schema: AssignResourceSchema,
  description:
    "Gives the respondent one version of a research design held in a `table` (`design`), chosen by least fill, and that version's tasks. Optional `when` limits who is assigned.",
  authoring: "named",
  members: {
    version: {
      schema: z.union([z.string(), z.number(), z.boolean()]).nullable(),
      description:
        "The version this respondent was given, from the design's `version` column; null when the respondent was not assigned.",
      example: "claimSets.version",
      type: (resource, ctx) =>
        unionType(
          columnType(designTable(resource, ctx)?.columns?.version),
          "null",
        ),
    },
    tasks: {
      schema: z.array(z.array(z.record(z.string(), CELL))),
      description:
        "The design's rows for this respondent's version, grouped by task in task order: one list per task, each holding that task's rows. [] when the respondent was not assigned.",
      example: "claimSets.tasks",
      type: (resource, ctx) => arrayType(arrayType(rowType(resource, ctx))),
    },
  },
  toHcl(resource, ctx) {
    return ctx.block(
      Object.entries(resource)
        .filter(
          ([key, value]) =>
            key !== "kind" && key !== "name" && value !== undefined,
        )
        .map(([key, value]) =>
          key === "design"
            ? ctx.expression(key, resource.design)
            : ctx.attribute(key, value),
        ),
    );
  },
  fromHcl(label, body, ctx) {
    const name = label!;
    if (body.design === undefined)
      throw new Error(
        `assign "${name}" must declare \`design\`, the table that holds the design, for example \`design = claimDesign\``,
      );
    const when = ctx.unwrapRuntimeExpression(body.when, "when");
    return {
      kind: "assign",
      name,
      design: readNameReference(
        body.design,
        "design",
        "a declared table",
        "claimDesign",
      ),
      ...(when !== undefined ? { when } : {}),
    };
  },
  verify(resource, ctx) {
    const path = `${ctx.path}.design`;
    const kind = ctx.scope.declared.get(resource.design);
    if (kind !== "table")
      ctx.emit({
        path,
        level: "low",
        reason:
          kind === undefined
            ? `table "${resource.design}" is not declared`
            : `"${resource.design}" is a ${kind}; assign.design must name a declared \`table\``,
      });
    else {
      const table = ctx.scope.resourceScopes?.resources.get(resource.design) as
        TableResource | undefined;
      const missing = DESIGN_COLUMNS.filter(
        (column) => table?.columns && !(column in table.columns),
      );
      if (missing.length)
        ctx.emit({
          path,
          level: "low",
          reason: `table "${resource.design}" declares its columns without ${missing.map((column) => `"${column}"`).join(" and ")}; a design has a "version" and a "task" column`,
        });
    }
    ctx.scope.declared.set(resource.name, "assign");
  },
});
