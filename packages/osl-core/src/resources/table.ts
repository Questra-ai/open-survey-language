import {
  TRANSLATION_FIELDS,
  type Translations,
} from "../shared/translations.ts";
/**
 * `table` — rectangular lookup data read from a file the host stores for the
 * survey (or inline rows).
 *
 * Used for spreadsheet-driven computes. The table itself does
 * not declare a match column — callers pick columns in `lookup` /
 * `lookupRow` / `column` / `rows` expression builtins.
 *
 * Authoring:
 *   table "brandSegments" {
 *     from  = file("vehicle-brands.xlsx")
 *     sheet = "Brands"   # workbooks only; ignored for delimited text
 *   }
 *
 *   table "tiny" {
 *     rows = [
 *       { BrandCode = 1, Luxury = "Y" },
 *     ]
 *   }
 */
import { z } from "zod";
import { ANNOTATION_FIELDS, type Annotations } from "../shared/annotations.ts";
import { IdentifierSchema, type Identifier } from "../shared/identifier.ts";
import {
  FileNameSchema,
  readFileCall,
  type FileName,
} from "../shared/file-name.ts";
import type { HclMapContext, ResourceKindSpec } from "./registry.ts";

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
    ...ANNOTATION_FIELDS,
    ...TRANSLATION_FIELDS,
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
  annotations?: Annotations;
  translations?: Translations;
};

export const tableKind: ResourceKindSpec<TableResource> = {
  kind: "table",
  schema: TableResourceSchema,
  description:
    'Rectangular lookup table read from a stored file (`from = file("brands.csv")`) or inline `rows`. Queried via `lookup` / `lookupRow` / `lookupRows` / `column` / `rows` — match columns are chosen at the call site, not on the table.',
  authoring: "named",
  exposes: { presented: false, value: false, answered: false },
  fromHcl(label, body, ctx) {
    const name = label!;
    const fromRaw = body["from"];
    const rowsRaw = body["rows"];
    const sheetRaw = body["sheet"];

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
      };
    }

    if (!Array.isArray(rowsRaw)) {
      throw new Error(`table "${name}" rows must be an array of objects`);
    }
    const rows = rowsRaw.map((row, i) => mapInlineRow(name, row, i, ctx));
    return { kind: "table", name, rows };
  },
  verify(resource, ctx) {
    if (resource.rows !== undefined && resource.rows.length === 0) {
      ctx.emit({
        level: "medium",
        path: `${ctx.path}.rows`,
        reason: "table.rows is empty — lookups will always miss",
      });
    }
    ctx.scope.declared.set(resource.name, "table");
  },
};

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
