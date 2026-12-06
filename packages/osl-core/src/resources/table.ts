/**
 * `table` — rows of reference data that expressions look things up in:
 * inline `rows`, or a file the host stores for the survey
 * (`from = file("customers.csv")`, with `sheet` for a workbook).
 *
 *   table "customers" {
 *     from    = file("customers.csv")
 *     columns = { id = "text", segment = "text", visits = "number" }
 *   }
 *
 * `columns` is optional. It declares the columns the table has and each
 * one's type. When it is declared, every lookup's column name is checked
 * against it without opening the file, and inline rows are checked against
 * it; the host checks an attached file against it. Match columns are chosen
 * at the call site (`lookup`, `lookupRow`, `lookupRows`, `column`, `rows`).
 *
 * A table whose columns include `version` and `task` holds a research
 * design and offers `.versions`: one record per version, carrying that
 * version's rows grouped by task. A `pick` gives a respondent one of them.
 */
import { z } from "zod";
import { ANNOTATION_FIELDS, type Annotations } from "../shared/annotations.ts";
import { IdentifierSchema, type Identifier } from "../shared/identifier.ts";
import { HclAttributeError } from "../shared/name-reference.ts";
import {
  FileNameSchema,
  readFileCall,
  type FileName,
} from "../shared/file-name.ts";
import type { HclMapContext } from "./registry.ts";
import { defineResource } from "./definition.ts";
import {
  arrayType,
  unionType,
  type ValueType,
} from "../expressions/value-types.ts";

/** The columns every design has. */
export const DESIGN_COLUMNS = ["version", "task"] as const;

/** The types a declared column may have, matching the values a cell holds. */
export const TableColumnTypeSchema = z.enum(["text", "number", "boolean"]);
export type TableColumnType = z.infer<typeof TableColumnTypeSchema>;

const TableCellSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
]);

export const TableResourceSchema = z
  .object({
    kind: z.literal("table"),
    name: IdentifierSchema,
    /**
     * Name of the file that holds the table, authored as
     * `from = file("brands.csv")`. The host reads and validates the file.
     */
    from: FileNameSchema.optional(),
    /** Worksheet name when `from` names a workbook. */
    sheet: z.string().min(1).optional(),
    /**
     * Inline rows for fixtures / tiny tables. Mutually exclusive with `from`.
     * Keys are column headers; values are cell scalars.
     */
    rows: z.array(z.record(z.string(), TableCellSchema)).optional(),
    /** The columns the table has, each with its type. */
    columns: z
      .record(z.string().min(1), TableColumnTypeSchema)
      .refine((columns) => Object.keys(columns).length > 0, {
        message: "table.columns must declare at least one column",
      })
      .optional(),
    ...ANNOTATION_FIELDS,
  })
  .superRefine((resource, ctx) => {
    const hasFrom = resource.from !== undefined;
    const hasRows = resource.rows !== undefined;
    if (hasFrom === hasRows) {
      ctx.addIssue({
        code: "custom",
        message:
          "table must declare exactly one of `from` (a file) or `rows` (inline)",
      });
    }
    if (resource.sheet !== undefined && !hasFrom) {
      ctx.addIssue({
        code: "custom",
        path: ["sheet"],
        message: "table.sheet is only valid together with `from`",
      });
    }
  });

export type TableResource = {
  kind: "table";
  name: Identifier;
  from?: FileName;
  sheet?: string;
  rows?: Array<Record<string, string | number | boolean | null>>;
  columns?: Record<string, TableColumnType>;
  annotations?: Annotations;
};

export const tableKind = defineResource<TableResource>({
  kind: "table",
  schema: TableResourceSchema,
  description:
    'Rows of reference data, inline (`rows`) or from a stored file (`from = file("brands.csv")`, with `sheet` for a workbook). Optional `columns` declares each column and its type; lookups are then checked against it. Read through `lookup`, `lookupRow`, `lookupRows`, `column` and `rows`; match columns are chosen at the call site. A table whose columns include `version` and `task` holds a research design and offers `.versions`, which a `pick` gives from.',
  authoring: "named",
  members: {
    versions: {
      schema: z.array(
        z.object({
          version: z.union([z.string(), z.number(), z.boolean()]),
          tasks: z.array(z.array(z.record(z.string(), TableCellSchema))),
        }),
      ),
      description:
        "The research design the table holds, one record per version in the order the versions first appear: `{ version, tasks }`, where `version` is the `version` cell and `tasks` holds that version's rows grouped by task in task order, one list of rows per task. Only on a table whose columns include `version` and `task`; a table that does not declare its columns offers it too. A `pick` gives a respondent one version: `from = claimDesign.versions`.",
      example: "claimDesign.versions",
      type: (resource) => versionsType(resource),
      availability: {
        when: (resource) => isDesignTable(resource),
        otherwise:
          'a table offers `.versions` only where its columns include "version" and "task", the columns of a research design',
      },
    },
  },
  fromHcl(label, body, ctx) {
    const name = label!;
    const fromRaw = body["from"];
    const rowsRaw = body["rows"];
    const sheetRaw = body["sheet"];

    const columns = readColumns(name, body["columns"], ctx);
    const from =
      fromRaw !== undefined
        ? readFileCall(ctx.stripInterp(fromRaw), `table "${name}" from`)
        : undefined;
    const sheet =
      sheetRaw !== undefined
        ? (ctx.stripInterp(sheetRaw) as string | undefined)
        : undefined;

    if (from !== undefined && rowsRaw !== undefined) {
      throw new Error(
        `table "${name}" must declare exactly one of \`from\` or \`rows\`, not both`,
      );
    }
    if (from === undefined && rowsRaw === undefined) {
      throw new Error(
        `table "${name}" must declare \`from = file("…")\` or \`rows = [...]\``,
      );
    }
    if (sheet !== undefined && from === undefined) {
      throw new Error(
        `table "${name}" sheet is only valid together with \`from\``,
      );
    }
    if (from !== undefined) {
      if (
        sheet !== undefined &&
        (typeof sheet !== "string" || sheet.length === 0)
      ) {
        throw new Error(`table "${name}" sheet must be a non-empty string`);
      }
      return {
        kind: "table",
        name,
        from,
        ...(sheet !== undefined ? { sheet } : {}),
        ...(columns !== undefined ? { columns } : {}),
      };
    }

    if (!Array.isArray(rowsRaw)) {
      throw new Error(`table "${name}" rows must be an array of objects`);
    }
    const rows = rowsRaw.map((row, i) => mapInlineRow(name, row, i, ctx));
    return {
      kind: "table",
      name,
      rows,
      ...(columns !== undefined ? { columns } : {}),
    };
  },
  verify(resource, ctx) {
    if (resource.rows !== undefined && resource.rows.length === 0) {
      ctx.emit({
        level: "medium",
        path: `${ctx.path}.rows`,
        reason: "table.rows is empty — lookups will always miss",
      });
    }
    // Inline rows hold only declared columns, each of its declared type. A
    // row may leave a column out, as a file may leave a cell empty.
    if (resource.columns !== undefined)
      resource.rows?.forEach((row, i) => {
        for (const [column, cell] of Object.entries(row)) {
          const type = resource.columns![column];
          const path = `${ctx.path}.rows[${i}]`;
          if (type === undefined)
            ctx.emit({
              level: "low",
              path,
              reason: `table "${resource.name}" does not declare a column "${column}"; its columns are ${describeColumns(resource.columns!)}`,
            });
          else if (cell !== null && !cellHasType(cell, type))
            ctx.emit({
              level: "low",
              path,
              reason: `table "${resource.name}" column "${column}" is ${type}, but this row holds ${JSON.stringify(cell)}`,
            });
        }
      });
    ctx.scope.declared.set(resource.name, "table");
  },
});

/**
 * Whether a table can hold a research design: its declared columns include
 * `version` and `task`, or it declares no columns, so any column may be there.
 */
export function isDesignTable(resource: TableResource): boolean {
  return (
    resource.columns === undefined ||
    DESIGN_COLUMNS.every((column) => column in resource.columns!)
  );
}

function columnType(type: TableColumnType | undefined): ValueType {
  return type === "text"
    ? "string"
    : type === "number"
      ? "number"
      : type === "boolean"
        ? "boolean"
        : unionType("string", "number", "boolean");
}

/**
 * One row of a table: its declared columns, each of its type or null (a row
 * may leave a cell empty), or columns not known before the survey runs.
 */
export function tableRowType(resource: TableResource): ValueType {
  const columns = resource.columns;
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

/** A version record: its `version` cell and its rows grouped by task. */
export function versionType(resource: TableResource): ValueType {
  return {
    type: "object",
    fields: {
      version: columnType(resource.columns?.version),
      tasks: arrayType(arrayType(tableRowType(resource))),
    },
  };
}

function versionsType(resource: TableResource): ValueType {
  return arrayType(versionType(resource));
}

function cellHasType(
  cell: string | number | boolean,
  type: TableColumnType,
): boolean {
  return type === "text"
    ? typeof cell === "string"
    : type === "number"
      ? typeof cell === "number"
      : typeof cell === "boolean";
}

/** `"id", "segment"` — for messages. */
export function describeColumns(columns: Record<string, unknown>): string {
  return Object.keys(columns)
    .map((column) => JSON.stringify(column))
    .join(", ");
}

function readColumns(
  tableName: string,
  raw: unknown,
  ctx: HclMapContext,
): Record<string, TableColumnType> | undefined {
  if (raw === undefined) return undefined;
  if (!ctx.isObject(raw))
    throw new Error(
      `table "${tableName}" columns must be an object of column name → type, for example \`columns = { id = "text" }\``,
    );
  return Object.fromEntries(
    Object.entries(raw).map(([column, type]) => [
      column,
      ctx.stripInterp(type) as TableColumnType,
    ]),
  );
}

function mapInlineRow(
  tableName: string,
  raw: unknown,
  index: number,
  ctx: HclMapContext,
): Record<string, string | number | boolean | null> {
  if (!ctx.isObject(raw)) {
    throw new Error(
      `table "${tableName}" rows[${index}] must be an object of column → cell`,
    );
  }
  const out: Record<string, string | number | boolean | null> = {};
  for (const [col, cell] of Object.entries(raw)) {
    const expression = ctx.bareExpression(cell);
    if (expression !== undefined)
      throw new HclAttributeError(
        "rows",
        `table "${tableName}" rows[${index}].${col} is a string, a number, a boolean or null written as it is, never an expression: \`${expression}\` is an expression`,
      );
    const stripped = ctx.stripInterp(cell);
    if (
      stripped === null ||
      typeof stripped === "string" ||
      typeof stripped === "number" ||
      typeof stripped === "boolean"
    ) {
      out[col] = stripped;
      continue;
    }
    throw new Error(
      `table "${tableName}" rows[${index}].${col} must be a string, number, boolean, or null`,
    );
  }
  return out;
}
