/**
 * `numberGrid` — each cell holds a number, as a `number` does.
 *
 * Authored as `numberGrid "<Name>" { prompt = "...", rows = [ ... ], columns = [ ... ] }`.
 * `integer`, `min` and `max` apply to each cell. `rowSum` and `columnSum` set
 * what each row's or each column's cells must add up to, which is how points
 * are allocated: a number, or an expression such as an earlier answer. A
 * total that does not match fails with the `sum` message. Without `columns`,
 * each row holds one cell.
 */
import { z } from "zod";
import { IdentifierSchema } from "../shared/identifier.ts";
import { expressionField } from "../shared/expression.ts";
import { DisplayTextSchema } from "../shared/translations.ts";
import { unanswered } from "../expressions/value-types.ts";
import { defineResource } from "./definition.ts";
import {
  checkNumericBounds,
  NUMBER_LIMIT_FIELDS,
  numberType,
  readTypedInputFields,
  typedInputFields,
  typedInputMembers,
  verifyTypedInput,
} from "./typed-input.ts";
import {
  gridAxisFields,
  gridAxisOutputs,
  GridColumnSchema,
  gridColumnsSchema,
  gridRowsSchema,
  gridToHcl,
  readGridAxes,
  verifyGridAxes,
} from "./grid.ts";

const NumberGridRowsSchema = gridRowsSchema("numberGrid");
const NumberGridColumnsSchema = gridColumnsSchema(
  "numberGrid",
  GridColumnSchema,
);

const { placeholder: _placeholder, ...NUMBER_GRID_FIELDS } = typedInputFields(
  "numberGrid",
  ["required", "range", "sum"],
);

/** A total: a number, or an expression that gives one. */
const sumField = () =>
  z.union([z.number(), expressionField("number")]).optional();
const { columns: NumberGridColumnsField, ...NUMBER_GRID_AXES } = gridAxisFields(
  NumberGridRowsSchema,
  NumberGridColumnsSchema,
);

/** @public */
export const NumberGridResourceSchema = z
  .object({
    kind: z.literal("numberGrid"),
    name: IdentifierSchema,
    ...NUMBER_GRID_AXES,
    /** Omitted: each row holds one cell. */
    columns: NumberGridColumnsField.optional(),
    ...NUMBER_GRID_FIELDS,
    /** `integer`, `min` and `max` limit each cell. */
    ...NUMBER_LIMIT_FIELDS,
    /** What the cells of each row must add up to: a number or an expression. */
    rowSum: sumField(),
    /** What the cells of each column must add up to; without columns, all the cells. */
    columnSum: sumField(),
    /** Wording shown before each cell, such as "$". */
    prefix: DisplayTextSchema.optional(),
    /** Wording shown after each cell, such as "%". */
    suffix: DisplayTextSchema.optional(),
  })
  .superRefine((value, ctx) => {
    checkNumericBounds(value, ctx);
    if (value.integer === true)
      for (const key of ["rowSum", "columnSum"] as const)
        if (typeof value[key] === "number" && !Number.isInteger(value[key]))
          ctx.addIssue({
            code: "custom",
            path: [key],
            message: `${key} must be a whole number when integer = true`,
          });
    if (value.rowSum !== undefined && value.columns === undefined)
      ctx.addIssue({
        code: "custom",
        path: ["rowSum"],
        message:
          "rowSum needs columns: without them each row holds one cell; use columnSum to total the cells",
      });
  });

/** @public */
export type NumberGridResource = z.infer<typeof NumberGridResourceSchema>;

const cell = z.number().nullable();

export const numberGridKind = defineResource<NumberGridResource>({
  kind: "numberGrid",
  schema: NumberGridResourceSchema,
  description:
    "Grid of numbers. Each cell holds a number, limited by integer, min and max; rowSum and columnSum (a number or an expression) set what rows or columns add up to.",
  authoring: "named",
  inputBinding: true,
  members: {
    ...typedInputMembers<NumberGridResource>(
      {
        schema: z
          .record(z.string(), z.union([z.record(z.string(), cell), cell]))
          .nullable(),
        description:
          'The numbers of each row, keyed by row value: a record keyed by column value (`spend.value["food"]["week"]`), or, without columns, the row\'s one number (`spend.value["food"]`). A blank cell is null; the whole value is null before submission and on an opt-out.',
        example: 'spend.value["food"]["week"]',
        type: (resource) => {
          const number = unanswered(numberType(resource));
          return unanswered({
            type: "record",
            values:
              resource.columns === undefined
                ? number
                : { type: "record", values: number },
          });
        },
      },
      "spend",
    ),
    ...gridAxisOutputs<NumberGridResource>(
      "spend",
      NumberGridRowsSchema,
      NumberGridColumnsSchema,
      true,
    ),
  },
  toHcl: gridToHcl,
  fromHcl(label, body, ctx) {
    const name = label!;
    // `placeholder` is not a field of a grid.
    const { placeholder: _placeholder, ...fields } = body;
    return {
      kind: "numberGrid",
      name,
      ...readTypedInputFields("numberGrid", name, fields, ctx, [
        "integer",
        "min",
        "max",
        "prefix",
        "suffix",
      ]),
      ...Object.fromEntries(
        (["rowSum", "columnSum"] as const).flatMap((key) => {
          const value = ctx.mapValue(body[key]);
          if (body[key] === undefined) return [];
          return [
            [
              key,
              typeof value === "number"
                ? value
                : ctx.requireRuntimeExpression(body[key], key),
            ],
          ];
        }),
      ),
      ...readGridAxes("numberGrid", name, body, ctx, {
        columnsRequired: false,
        columnOmit: ["exclusive", "terminate", "otherSpecify"],
      }),
    } as NumberGridResource;
  },
  verify(resource, ctx) {
    verifyTypedInput(resource, ctx, { family: "number" });
    verifyGridAxes(resource, ctx);
  },
});
