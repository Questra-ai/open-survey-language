/**
 * `quota` — named cells, each with a condition and a limit. Respondents who
 * complete and match a cell are counted against it.
 *
 *     quota "gender" {
 *       outcome = quotaFull
 *
 *       cell "male" {
 *         when  = S2.value == 1
 *         limit = 500
 *       }
 *       cell "female" {
 *         when  = S2.value == 2
 *         limit = 500
 *       }
 *     }
 *
 * With an `outcome` whose disposition is `overQuota` (the built-in
 * `overQuota` or a declared one), a respondent who matches a full cell ends
 * with it, over quota. Without one, the quota counts but never ends anyone,
 * and `<quota>.<cell>.full` can be read to route. A respondent who
 * matches no cell carries on, uncounted. The quota's own `when` limits who
 * is eligible for any of its cells.
 */
import { z } from "zod";
import { ANNOTATION_FIELDS } from "../shared/annotations.ts";
import { expressionField } from "../shared/expression.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import { readNameReference } from "../shared/name-reference.ts";
import type { ValueType } from "../expressions/value-types.ts";
import { defineResource } from "./definition.ts";
import { checkOutcomeReference } from "./outcome.ts";
import type { HclMapContext, ResourceKindSpec } from "./registry.ts";

const CELLS_MEMBER = "cells";

export const QuotaCellSchema = z.object({
  name: IdentifierSchema,
  when: expressionField("boolean"),
  /** How many completes the cell takes. Required. */
  limit: z.number().int().min(0),
});
export type QuotaCell = z.infer<typeof QuotaCellSchema>;

export const QuotaResourceSchema = z
  .object({
    kind: z.literal("quota"),
    name: IdentifierSchema,
    when: expressionField("boolean").optional(),
    /** The outcome, with disposition `overQuota`, a respondent who matches a full cell ends with. */
    outcome: IdentifierSchema.optional(),
    method: z.literal("leastFill").optional(),
    cells: z.array(QuotaCellSchema).min(1),
    ...ANNOTATION_FIELDS,
  })
  .superRefine((quota, ctx) => {
    const seen = new Set<string>();
    quota.cells.forEach((cell, i) => {
      if (cell.name === CELLS_MEMBER)
        ctx.addIssue({
          code: "custom",
          path: ["cells", i, "name"],
          message: `a quota cell cannot be named "${CELLS_MEMBER}": \`<quota>.${CELLS_MEMBER}\` lists the cells a respondent matched`,
        });
      if (seen.has(cell.name))
        ctx.addIssue({
          code: "custom",
          path: ["cells", i, "name"],
          message: `quota cell "${cell.name}" is declared more than once`,
        });
      seen.add(cell.name);
    });
  });
export type QuotaResource = z.infer<typeof QuotaResourceSchema>;

/** `<quota>.<cell>`: one cell's state. */
const CELL_OUTPUT: ValueType = { type: "object", fields: { full: "boolean" } };

const members = {
  [CELLS_MEMBER]: {
    schema: z.array(IdentifierSchema),
    description:
      "The names of the cells this respondent matched, or the single assigned cell with least fill (empty if none), as a set: the language states no order. Each cell is also read by name: `<quota>.<cell>.full` is true once that cell has reached its `limit`. The counts themselves are the host's.",
    example: 'contains(gender.cells, "male")',
  },
};

const definition = defineResource<QuotaResource>({
  kind: "quota",
  schema: QuotaResourceSchema,
  description:
    'Named `cell` blocks, each with a `when` and a required `limit`, counting respondents who complete. With an `outcome` whose disposition is `overQuota` (the built-in `overQuota` or a declared one) a respondent who matches a full cell ends with it; without one, the quota counts but never ends anyone, and `<quota>.<cell>.full` can be read to route. With method = "leastFill", assign one matching positive-limit cell by the lowest fraction of its limit filled. An enforcing quota exits only when every matching cell is full. A respondent who matches no cell carries on.',
  authoring: "named",
  members,
  hclAttributes: { omit: ["cells"] },
  fromHcl(label, body, ctx) {
    const cellsRaw = body["cell"];
    const cells: QuotaCell[] = [];
    if (ctx.isObject(cellsRaw))
      for (const [cellName, candidates] of Object.entries(cellsRaw)) {
        if (!Array.isArray(candidates)) continue;
        for (const candidate of candidates)
          if (ctx.isObject(candidate))
            cells.push(mapCell(cellName, candidate, ctx));
      }
    if (cells.length === 0)
      throw new Error(
        `quota "${label}" must declare at least one \`cell "..." { ... }\` block`,
      );
    const when = ctx.unwrapRuntimeExpression(body["when"], "when");
    return {
      kind: "quota",
      name: label!,
      ...(when !== undefined ? { when } : {}),
      ...(body["outcome"] !== undefined
        ? {
            outcome: readNameReference(
              body["outcome"],
              "outcome",
              "a declared outcome",
              "quotaFull",
            ),
          }
        : {}),
      ...(body.method === undefined
        ? {}
        : { method: z.literal("leastFill").parse(body.method) }),
      cells,
    };
  },
  verify(resource, ctx) {
    if (resource.outcome !== undefined)
      checkOutcomeReference(
        resource.outcome,
        `${ctx.path}.outcome`,
        ctx.scope,
        ctx.emit,
        { disposition: "overQuota", owner: "`quota.outcome`" },
      );
    resource.cells.forEach((_, i) => ctx.visit(`${ctx.path}.cells[${i}]`));
    ctx.scope.declared.set(resource.name, "quota");
  },
});

export const quotaKind: ResourceKindSpec<QuotaResource> = {
  ...definition,
  kind: "quota",
  // Each cell is a member of its own: `<quota>.<cell>.full`.
  outputType(resource, member, context) {
    if (resource.cells.some((cell) => cell.name === member)) return CELL_OUTPUT;
    return definition.outputType?.(resource, member, context);
  },
};

/** Whether `<quota>.<member>` reads one of this quota's cells. */
export function isQuotaCell(resource: QuotaResource, member: string): boolean {
  return resource.cells.some((cell) => cell.name === member);
}

const CELL_ATTRIBUTES = new Set(["when", "limit"]);

function mapCell(
  name: string,
  raw: Record<string, unknown>,
  ctx: HclMapContext,
): QuotaCell {
  for (const key of Object.keys(raw))
    if (!CELL_ATTRIBUTES.has(key))
      throw new Error(`Unknown attribute "${key}" on quota cell "${name}".`);
  const limit = ctx.toNumber(raw["limit"]);
  return {
    name,
    when: ctx.requireRuntimeExpression(raw["when"], `cell "${name}".when`),
    ...(limit !== undefined ? { limit } : {}),
  } as QuotaCell;
}
