/**
 * `radioGrid` — each row holds one pick from the columns, as a `radio` does.
 *
 * Authored as `radioGrid "<Name>" { prompt = "...", rows = [ ... ], columns = [ ... ] }`,
 * where `rows` and `columns` are each a literal list of entries and groups or
 * an expression. A column may carry `terminate` (`true` or
 * `{ outcome, message }`): a respondent who picks it in any row exits. A
 * card sort is a `radioGrid` with `"osl/widget" = "cardSort"`.
 */
import { z } from "zod";
import { IdentifierSchema } from "../shared/identifier.ts";
import { ChoiceValueSchema, flattenChoices } from "../shared/choice.ts";
import { unanswered } from "../expressions/value-types.ts";
import type { OutputContext } from "../expressions/resource-types.ts";
import { verifyInputResourceCommon } from "../verifier/input-resource.ts";
import { defineResource } from "./definition.ts";
import {
  checkColumnCounts,
  COLUMN_COUNT_FIELDS,
  gridAxisFields,
  gridAxisOutputs,
  RadioGridColumnSchema,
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

const RadioGridRowsSchema = gridRowsSchema("radioGrid");
const RadioGridColumnsSchema = gridColumnsSchema(
  "radioGrid",
  RadioGridColumnSchema,
);

/** @public */
export const RadioGridResourceSchema = z
  .object({
    kind: z.literal("radioGrid"),
    name: IdentifierSchema,
    ...gridAxisFields(RadioGridRowsSchema, RadioGridColumnsSchema),
    ...COLUMN_COUNT_FIELDS,
    ...pickGridFields("radioGrid", ["required", "range"]),
  })
  .superRefine(checkColumnCounts);

/** @public */
export type RadioGridResource = z.infer<typeof RadioGridResourceSchema>;

type Context = OutputContext;

const radioGridOutputs = {
  value: {
    schema: z.record(z.string(), ChoiceValueSchema.nullable()).nullable(),
    description:
      'The picked column value of each row, keyed by row value: `taste.value["sweet"]`. A row left blank on an optional grid is null; the whole value is null before submission.',
    example: 'taste.value["sweet"]',
    type: (resource: RadioGridResource, ctx: Context) =>
      unanswered({
        type: "record",
        values: unanswered(gridColumnValueType(resource, ctx)),
      }),
  },
  selected: {
    schema: z.record(z.string(), GridSelectionSchema.nullable()).nullable(),
    description:
      'The picked column of each row as `{ value, label }`, keyed by row value: `taste.selected["sweet"].label`. A row left blank is null; the whole value is null before submission.',
    example: 'taste.selected["sweet"].label',
    type: (resource: RadioGridResource, ctx: Context) =>
      unanswered({
        type: "record",
        values: unanswered(gridSelectionType(resource, ctx)),
      }),
  },
  ...gridAxisOutputs<RadioGridResource>(
    "taste",
    RadioGridRowsSchema,
    RadioGridColumnsSchema,
    false,
  ),
  ...pickGridStateOutputs("taste"),
};

export const radioGridKind = defineResource<RadioGridResource>({
  kind: "radioGrid",
  schema: RadioGridResourceSchema,
  description:
    "Grid of single picks. Each row holds one pick from the columns; columnMin and columnMax bound how many rows pick each column.",
  authoring: "named",
  inputBinding: true,
  members: radioGridOutputs,
  toHcl: gridToHcl,
  fromHcl(label, body, ctx) {
    const name = label!;
    return {
      kind: "radioGrid",
      name,
      ...readPickGridFields("radioGrid", name, body, ctx),
      ...readGridAxes("radioGrid", name, body, ctx, {
        columnsRequired: true,
        columnOmit: ["exclusive", "otherSpecify"],
      }),
      ...(body.columnMin !== undefined
        ? { columnMin: ctx.mapValue(body.columnMin) }
        : {}),
      ...(body.columnMax !== undefined
        ? { columnMax: ctx.mapValue(body.columnMax) }
        : {}),
    } as RadioGridResource;
  },
  verify(resource, ctx) {
    verifyInputResourceCommon(resource, ctx);
    verifyGridAxes(resource, ctx);
    if (
      resource.columns.kind === "static" &&
      flattenChoices(resource.columns.choices).length < 2
    )
      ctx.emit({
        path: `${ctx.path}.columns`,
        level: "low",
        reason:
          "radioGrid has fewer than 2 columns, so each row has nothing to pick between",
      });
  },
});
