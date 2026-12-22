/**
 * What `radioGrid`, `checkboxGrid`, `numberGrid` and `textGrid` share: `rows`
 * and `columns`, each a literal list of entries and groups or an expression,
 * `rowOrder` and `columnOrder`, and the `rows` and `columns` outputs. A row
 * may carry its own `leftLabel` and `rightLabel`. Each grid adds what one cell
 * holds and its answer shape.
 */
import { z } from "zod";
import { promptOutput } from "./prompt-output.ts";
import { ContentSchema } from "../shared/content.ts";
import { INPUT_FIELDS, readInputFields } from "../shared/input-fields.ts";
import { ELEMENT_FIELDS } from "../shared/element-fields.ts";
import {
  ChoiceOrderSchema,
  ChoiceSchema,
  ChoiceValueSchema,
  choiceEntriesSchema,
  flattenChoices,
  type ChoiceOrder,
} from "../shared/choice.ts";
import {
  choiceSourceSchema,
  type ChoiceEntriesSource,
} from "../shared/choice-source.ts";
import { choiceEntryType, choiceSourceType } from "../shared/answer-types.ts";
import {
  arrayType,
  memberType,
  type ValueType,
} from "../expressions/value-types.ts";
import type { OutputContext } from "../expressions/resource-types.ts";
import type { OutputDefinition } from "./definition.ts";
import type { HclMapContext, VerifyContext } from "./registry.ts";
import {
  messagesSchema,
  readMessages,
  type MessageKey,
} from "./typed-input.ts";

export type GridKind = "radioGrid" | "checkboxGrid" | "numberGrid" | "textGrid";

/** The end labels a row may carry, such as a semantic differential's pair. */
const ROW_LABELS = ["leftLabel", "rightLabel"] as const;

/** A row: `value`, `label`, `locked`, `when`, and its own end labels. */
export const GridRowSchema = ChoiceSchema.omit({
  exclusive: true,
  terminate: true,
  otherSpecify: true,
})
  .extend({
    /** Wording at the row's left end, such as "Cheap". */
    leftLabel: ContentSchema.optional(),
    /** Wording at the row's right end, such as "Expensive". */
    rightLabel: ContentSchema.optional(),
  })
  .strict();

/** A column: `value`, `label`, `locked` and `when`. */
export const GridColumnSchema = ChoiceSchema.omit({
  exclusive: true,
  terminate: true,
  otherSpecify: true,
}).strict();

/**
 * A column of a `radioGrid`: it may also carry `terminate`, so a respondent
 * who picks it in any row exits.
 */
export const RadioGridColumnSchema = ChoiceSchema.omit({
  exclusive: true,
  otherSpecify: true,
}).strict();

/** The rows of one grid kind: entries and groups, values unique across the list. */
export function gridRowsSchema(kind: GridKind) {
  return choiceEntriesSchema(GridRowSchema, `${kind} rows`);
}

/** The columns of one grid kind, for its column shape. */
export function gridColumnsSchema<
  C extends z.ZodType<z.infer<typeof ChoiceSchema>>,
>(kind: GridKind, column: C) {
  return choiceEntriesSchema(column, `${kind} columns`);
}

/** `rows`, `columns`, `rowOrder` and `columnOrder`. */
export function gridAxisFields<R extends z.ZodType, C extends z.ZodType>(
  rows: R,
  columns: C,
) {
  return {
    rows: choiceSourceSchema(rows),
    columns: choiceSourceSchema(columns),
    /** Order of the top-level rows; a row group moves as one unit. */
    rowOrder: ChoiceOrderSchema.optional(),
    /** Order of the top-level columns; a column group moves as one unit. */
    columnOrder: ChoiceOrderSchema.optional(),
  };
}

/** The question fields of the pick grids, which have no opt-out. */
export function pickGridFields(
  kind: GridKind,
  messageKeys: readonly MessageKey[],
) {
  return {
    prompt: ContentSchema.refine(
      (text) => text.trim().length > 0,
      `${kind}.prompt must contain nonempty content`,
    ),
    instructions: INPUT_FIELDS.instructions,
    validation: INPUT_FIELDS.validation,
    confirmation: INPUT_FIELDS.confirmation,
    autoSet: INPUT_FIELDS.autoSet,
    default: INPUT_FIELDS.default,
    disabled: INPUT_FIELDS.disabled,
    optional: INPUT_FIELDS.optional,
    messages: messagesSchema(messageKeys).optional(),
    ...ELEMENT_FIELDS,
  };
}

/** How many rows may pick each column, on the pick grids. */
export const COLUMN_COUNT_FIELDS = {
  columnMin: z
    .number()
    .int()
    .nonnegative()
    .optional()
    .describe("Fewest rows that pick each column."),
  columnMax: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("Most rows that pick each column."),
};

export function checkColumnCounts(
  value: { columnMin?: number; columnMax?: number },
  ctx: z.RefinementCtx,
) {
  if (
    value.columnMin !== undefined &&
    value.columnMax !== undefined &&
    value.columnMin > value.columnMax
  )
    ctx.addIssue({
      code: "custom",
      path: ["columnMin"],
      message: "columnMin must not exceed columnMax",
    });
}

type GridAxes = {
  kind: GridKind;
  name: string;
  rows: ChoiceEntriesSource;
  columns?: ChoiceEntriesSource;
  rowOrder?: ChoiceOrder;
  columnOrder?: ChoiceOrder;
};

/** HCL → IR for `rows`, `columns`, `rowOrder` and `columnOrder`. */
export function readGridAxes(
  kind: GridKind,
  name: string,
  body: Record<string, unknown>,
  ctx: HclMapContext,
  options: { columnsRequired: boolean; columnOmit: readonly string[] },
) {
  const owner = `${kind} "${name}"`;
  if (body.rows === undefined)
    throw new Error(
      `${owner} must declare \`rows\`: a list such as \`[{ value = "taste", label = "Taste" }]\` or an expression`,
    );
  if (options.columnsRequired && body.columns === undefined)
    throw new Error(
      `${owner} must declare \`columns\`: a list such as \`[{ value = 1, label = "Poor" }]\` or an expression`,
    );
  const out: Record<string, unknown> = {
    rows: ctx.mapChoiceEntries(body.rows, {
      owner,
      attribute: "rows",
      omit: ["exclusive", "terminate", "otherSpecify"],
      labels: ROW_LABELS,
    }),
  };
  if (body.columns !== undefined)
    out.columns = ctx.mapChoiceEntries(body.columns, {
      owner,
      attribute: "columns",
      omit: options.columnOmit,
    });
  for (const key of ["rowOrder", "columnOrder"] as const) {
    const order = ctx.stripInterp(body[key]);
    if (order === undefined) continue;
    if (typeof order !== "string")
      throw new Error(
        `${owner} ${key} must be one of ${ChoiceOrderSchema.options.map((o) => `"${o}"`).join(", ")}`,
      );
    out[key] = order;
  }
  return out;
}

/** HCL → IR for the question fields of a pick grid. */
export function readPickGridFields(
  kind: GridKind,
  name: string,
  body: Record<string, unknown>,
  ctx: HclMapContext,
) {
  if (body.prompt === undefined)
    throw new Error(`${kind} "${name}" requires prompt`);
  const fields = readInputFields(kind, name, body, ctx);
  return {
    ...fields,
    ...(body.messages !== undefined
      ? { messages: readMessages(body.messages, ctx) }
      : {}),
    ...ctx.readElementFields(body),
  };
}

/** IR → HCL: `rows` and `columns` as written. */
export function gridToHcl(
  resource: GridAxes,
  ctx: {
    attribute(name: string, value: unknown): string;
    expression(name: string, source: string): string;
    block(parts: string[]): string;
  },
) {
  return ctx.block(
    Object.entries(resource)
      .filter(
        ([key, value]) =>
          key !== "kind" && key !== "name" && value !== undefined,
      )
      .map(([key, value]) => {
        if (key !== "rows" && key !== "columns")
          return ctx.attribute(key, value);
        const axis = value as ChoiceEntriesSource;
        return axis.kind === "expression"
          ? ctx.expression(key, axis.expression)
          : ctx.attribute(key, axis.choices);
      }),
  );
}

/** Type of a column's value; `any` when the grid has no columns. */
export function gridColumnValueType(
  resource: Pick<GridAxes, "columns">,
  ctx: OutputContext,
): ValueType {
  return resource.columns === undefined
    ? "any"
    : memberType(choiceSourceType(resource.columns, ctx), "value");
}

/** A picked column, read as `{ value, label }`. */
export const GridSelectionSchema = z
  .object({ value: ChoiceValueSchema, label: z.string() })
  .strict();

export function gridSelectionType(
  resource: Pick<GridAxes, "columns">,
  ctx: OutputContext,
): ValueType {
  return {
    type: "object",
    fields: {
      value: gridColumnValueType(resource, ctx),
      label: "string",
    },
  };
}

/** The `rows` and `columns` outputs, for the grid's own entry schemas. */
export function gridAxisOutputs<R extends GridAxes>(
  name: string,
  rows: z.ZodType,
  columns: z.ZodType,
  columnsOptional: boolean,
) {
  return {
    rows: {
      schema: rows,
      description:
        "Its rows and row groups in the order written, with their settings. No respondent state.",
      example: `[for r in ${name}.rows : r.label]`,
      type: (resource: R, ctx: OutputContext) =>
        arrayType(choiceEntryType(resource.rows, ctx)),
    },
    columns: {
      schema: columns,
      description:
        "Its columns and column groups in the order written, with their settings. No respondent state.",
      example: `[for c in ${name}.columns : c.label]`,
      type: (resource: R, ctx: OutputContext) =>
        resource.columns === undefined
          ? arrayType("any")
          : arrayType(choiceEntryType(resource.columns, ctx)),
      ...(columnsOptional
        ? {
            availability: {
              when: (resource: R) => resource.columns !== undefined,
              otherwise: "it declares no `columns`; each row holds one cell",
            },
          }
        : {}),
    },
  } satisfies Record<string, OutputDefinition<R>>;
}

/** `answered`, `presented` and `elapsedSeconds` of a pick grid. */
export function pickGridStateOutputs(name: string) {
  return {
    prompt: promptOutput(name),
    answered: {
      schema: z.boolean(),
      description: "An answer was submitted.",
      example: `${name}.answered`,
    },
    presented: {
      schema: z.boolean(),
      description:
        "Execution presented this element; false also for an answer recorded by autoSet.",
      example: `${name}.presented`,
    },
    elapsedSeconds: {
      schema: z.number().nonnegative().nullable(),
      description:
        "Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted.",
      example: `${name}.elapsedSeconds`,
    },
  };
}

/** Checks every grid shares: its rows and columns as choice lists. */
export function verifyGridAxes(
  resource: GridAxes & { columnMin?: number },
  ctx: VerifyContext,
): void {
  ctx.visitDataType(
    {
      kind: "grid",
      rows: resource.rows,
      ...(resource.columns !== undefined ? { columns: resource.columns } : {}),
    },
    ctx.path,
    resource.name,
  );
  if (
    resource.columnMin !== undefined &&
    resource.columnMin > 0 &&
    resource.rows.kind === "static"
  ) {
    const rows = flattenChoices(resource.rows.choices).length;
    if (resource.columnMin > rows)
      ctx.emit({
        path: `${ctx.path}.columnMin`,
        level: "low",
        reason: `columnMin is ${resource.columnMin} but the grid has ${rows} rows`,
      });
  }
}
