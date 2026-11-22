/**
 * `textGrid` — each cell holds text, as a `text` does.
 *
 * Authored as `textGrid "<Name>" { prompt = "...", rows = [ ... ], columns = [ ... ] }`.
 * `minLength`, `maxLength`, `format` and `pattern` apply to each cell. Without
 * `columns`, each row holds one cell.
 */
import { z } from "zod";
import { IdentifierSchema } from "../shared/identifier.ts";
import { unanswered } from "../expressions/value-types.ts";
import { defineResource } from "./definition.ts";
import {
  checkLengthBounds,
  readTypedInputFields,
  TEXT_LIMIT_FIELDS,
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

const TextGridRowsSchema = gridRowsSchema("textGrid");
const TextGridColumnsSchema = gridColumnsSchema("textGrid", GridColumnSchema);

const { placeholder: _placeholder, ...TEXT_GRID_FIELDS } = typedInputFields(
  "textGrid",
  ["required", "length", "format"],
);
const { columns: TextGridColumnsField, ...TEXT_GRID_AXES } = gridAxisFields(
  TextGridRowsSchema,
  TextGridColumnsSchema,
);

/** @public */
export const TextGridResourceSchema = z
  .object({
    kind: z.literal("textGrid"),
    name: IdentifierSchema,
    ...TEXT_GRID_AXES,
    /** Omitted: each row holds one cell. */
    columns: TextGridColumnsField.optional(),
    ...TEXT_GRID_FIELDS,
    ...TEXT_LIMIT_FIELDS,
  })
  .superRefine(checkLengthBounds);

/** @public */
export type TextGridResource = z.infer<typeof TextGridResourceSchema>;

const cell = z.string().nullable();

export const textGridKind = defineResource<TextGridResource>({
  kind: "textGrid",
  schema: TextGridResourceSchema,
  description:
    "Grid of text. Each cell holds text, limited by minLength, maxLength, format and pattern.",
  authoring: "named",
  inputBinding: true,
  members: {
    ...typedInputMembers<TextGridResource>(
      {
        schema: z
          .record(z.string(), z.union([z.record(z.string(), cell), cell]))
          .nullable(),
        description:
          'The text of each row, keyed by row value: a record keyed by column value (`contacts.value["first"]["email"]`), or, without columns, the row\'s one text (`contacts.value["first"]`). A blank cell is null; the whole value is null before submission and on an opt-out.',
        example: 'contacts.value["first"]["email"]',
        type: (resource) => {
          const text = unanswered("string");
          return unanswered({
            type: "record",
            values:
              resource.columns === undefined
                ? text
                : { type: "record", values: text },
          });
        },
      },
      "contacts",
    ),
    ...gridAxisOutputs<TextGridResource>(
      "contacts",
      TextGridRowsSchema,
      TextGridColumnsSchema,
      true,
    ),
  },
  toHcl: gridToHcl,
  fromHcl(label, body, ctx) {
    const name = label!;
    // `placeholder` is not a field of a grid.
    const { placeholder: _placeholder, ...fields } = body;
    return {
      kind: "textGrid",
      name,
      ...readTypedInputFields("textGrid", name, fields, ctx, [
        "minLength",
        "maxLength",
        "format",
        "pattern",
      ]),
      ...readGridAxes("textGrid", name, body, ctx, {
        columnsRequired: false,
        columnOmit: ["exclusive", "terminate", "otherSpecify"],
      }),
    } as TextGridResource;
  },
  verify(resource, ctx) {
    verifyTypedInput(resource, ctx, { family: "text" });
    verifyGridAxes(resource, ctx);
  },
});
