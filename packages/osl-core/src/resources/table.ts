import {
  TRANSLATION_FIELDS,
  type Translations,
} from "../shared/translations.ts";
/**
 * `table` — rectangular lookup data bound to a `file` asset (or inline rows).
 *
 * Used for TRC-style “punch based on Excel” computes. The table itself does
 * not declare a match column — callers pick columns in `lookup` /
 * `lookupRow` / `column` / `rows` expression builtins.
 *
 * Authoring:
 *   table "brandSegments" {
 *     from  = vehicleBrandsXlsx
 *     sheet = "Brands"   # xlsx only; ignored for CSV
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
    /** Name of a `file` asset that holds CSV/xlsx bytes. */
    from: IdentifierSchema.optional(),
    /** Worksheet name when `from` points at an xlsx workbook. */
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
          "table must declare exactly one of `from` (file asset) or `rows` (inline)",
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
  from?: Identifier;
  sheet?: string;
  rows?: Array<Record<string, string | number | boolean | null>>;
  annotations?: Annotations;
  translations?: Translations;
};

export const TABLE_FILE_MIME_TYPES = [
  "text/csv",
  "text/tab-separated-values",
  "text/plain",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
] as const;

export const TABLE_FILE_MIME_SET: ReadonlySet<string> = new Set(
  TABLE_FILE_MIME_TYPES,
);

export const tableKind: ResourceKindSpec<TableResource> = {
  kind: "table",
  schema: TableResourceSchema,
  description:
    "Rectangular lookup table over a `file` asset (CSV/xlsx) or inline `rows`. Queried via `lookup` / `lookupRow` / `lookupRows` / `column` / `rows` — match columns are chosen at the call site, not on the table.",
  authoring: "named",
  exposes: { presented: false, value: false, answered: false },
  fromHcl(label, body, ctx) {
    const name = label!;
    const fromRaw = body["from"];
    const rowsRaw = body["rows"];
    const sheetRaw = body["sheet"];

    const from =
      fromRaw !== undefined
        ? (ctx.stripInterp(fromRaw) as string | undefined)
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
        `table "${name}" must declare \`from = <fileAsset>\` or \`rows = [...]\``,
      );
    }
    if (sheet !== undefined && from === undefined) {
      throw new Error(
        `table "${name}" sheet is only valid together with \`from\``,
      );
    }
    if (from !== undefined) {
      if (typeof from !== "string" || from.length === 0) {
        throw new Error(
          `table "${name}" from must be a non-empty file asset name`,
        );
      }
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
    if (resource.from !== undefined) {
      const kind = ctx.scope.declared.get(resource.from);
      if (kind === undefined) {
        ctx.emit({
          level: "low",
          path: `${ctx.path}.from`,
          reason: `table.from "${resource.from}" is not a declared resource`,
        });
      } else if (kind !== "file") {
        ctx.emit({
          level: "low",
          path: `${ctx.path}.from`,
          reason: `table.from "${resource.from}" must reference a file asset (found kind "${kind}")`,
        });
      }
    }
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
