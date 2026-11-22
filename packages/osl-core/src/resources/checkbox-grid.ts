/**
 * `checkboxGrid` — each row holds several picks from the columns, as a
 * `checkbox` does.
 *
 * Authored as `checkboxGrid "<Name>" { prompt = "...", rows = [ ... ], columns = [ ... ] }`.
 * `min` and `max` bound the picks in each row; an `exclusive` column clears
 * the row's other picks; a column may carry `terminate`, so a respondent who
 * picks it in any row exits. A card sort in which a card may go in several
 * categories is a `checkboxGrid` with `"osl/widget" = "cardSort"`.
 */
import { z } from "zod";
import { IdentifierSchema } from "../shared/identifier.ts";
import { ChoiceSchema, ChoiceValueSchema } from "../shared/choice.ts";
import { arrayType, unanswered } from "../expressions/value-types.ts";
import type { OutputContext } from "../expressions/resource-types.ts";
import { verifyInputResourceCommon } from "../verifier/input-resource.ts";
import { defineResource } from "./definition.ts";
import { checkNumericBounds } from "./typed-input.ts";
import {
  checkColumnCounts,
  COLUMN_COUNT_FIELDS,
  gridAxisFields,
  gridAxisOutputs,
  gridColumnsSchema,
  gridColumnValueType,
  gridRowsSchema,
  GridSelectionSchema,
  gridSelectionType,
  gridToHcl,
  pickGridFields,
  pickGridStateOutputs,
  readGridAxes,
  readPickGridFields,
  verifyGridAxes,
} from "./grid.ts";

/**
 * A column of a `checkboxGrid`: it may also be `exclusive` within its row,
 * and carry `terminate`, so a respondent who picks it in any row exits.
 */
export const CheckboxGridColumnSchema = ChoiceSchema.omit({
  otherSpecify: true,
}).strict();

const CheckboxGridRowsSchema = gridRowsSchema("checkboxGrid");
const CheckboxGridColumnsSchema = gridColumnsSchema(
  "checkboxGrid",
  CheckboxGridColumnSchema,
);

/** @public */
export const CheckboxGridResourceSchema = z
  .object({
    kind: z.literal("checkboxGrid"),
    name: IdentifierSchema,
    ...gridAxisFields(CheckboxGridRowsSchema, CheckboxGridColumnsSchema),
    /** Fewest picks in each row; defaults to 1. Only optional = true permits a row with none. */
    min: z.number().int().positive().optional(),
    /** Most picks in each row. */
    max: z.number().int().positive().optional(),
    ...COLUMN_COUNT_FIELDS,
    ...pickGridFields("checkboxGrid", ["required", "range"]),
  })
  .superRefine((value, ctx) => {
    checkNumericBounds(value, ctx);
    checkColumnCounts(value, ctx);
  });

/** @public */
export type CheckboxGridResource = z.infer<typeof CheckboxGridResourceSchema>;

type Context = OutputContext;

const checkboxGridOutputs = {
  value: {
    schema: z.record(z.string(), z.array(ChoiceValueSchema)).nullable(),
    description:
      'The picked column values of each row in the order picked, keyed by row value: `contains(seen.value["park"], "spring")`. A row left blank on an optional grid is []; the whole value is null before submission.',
    example: 'contains(seen.value["park"], "spring")',
    type: (resource: CheckboxGridResource, ctx: Context) =>
      unanswered({
        type: "record",
        values: arrayType(gridColumnValueType(resource, ctx)),
      }),
  },
  selected: {
    schema: z.record(z.string(), z.array(GridSelectionSchema)).nullable(),
    description:
      'The picked columns of each row as `{ value, label }` records in the order picked, keyed by row value: `[for c in seen.selected["park"] : c.label]`. The whole value is null before submission.',
    example: '[for c in seen.selected["park"] : c.label]',
    type: (resource: CheckboxGridResource, ctx: Context) =>
      unanswered({
        type: "record",
        values: arrayType(gridSelectionType(resource, ctx)),
      }),
  },
  ...gridAxisOutputs<CheckboxGridResource>(
    "seen",
    CheckboxGridRowsSchema,
    CheckboxGridColumnsSchema,
    false,
  ),
  ...pickGridStateOutputs("seen"),
};

export const checkboxGridKind = defineResource<CheckboxGridResource>({
  kind: "checkboxGrid",
  schema: CheckboxGridResourceSchema,
  description:
    "Grid of multiple picks. Each row holds one or more picks from the columns, between min and max; columnMin and columnMax bound how many rows pick each column.",
  authoring: "named",
  inputBinding: true,
  members: checkboxGridOutputs,
  toHcl: gridToHcl,
  fromHcl(label, body, ctx) {
    const name = label!;
    const plain: Record<string, unknown> = {};
    for (const key of ["min", "max", "columnMin", "columnMax"])
      if (body[key] !== undefined) plain[key] = ctx.mapValue(body[key]);
    return {
      kind: "checkboxGrid",
      name,
      ...readPickGridFields("checkboxGrid", name, body, ctx),
      ...readGridAxes("checkboxGrid", name, body, ctx, {
        columnsRequired: true,
        columnOmit: ["otherSpecify"],
      }),
      ...plain,
    } as CheckboxGridResource;
  },
  verify(resource, ctx) {
    verifyInputResourceCommon(resource, ctx);
    verifyGridAxes(resource, ctx);
  },
});
