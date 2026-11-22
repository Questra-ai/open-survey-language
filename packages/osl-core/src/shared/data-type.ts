/**
 * DataType — internal answer-shape union retained for `param.type` and
 * `var.type` (which describe a typed external/derived binding).
 *
 * Authored input bindings (the typed inputs, `radio`, `checkbox`, `rank`,
 * the grids, `maxdiff`, `conjoint`) are TOP-LEVEL resource kinds;
 * their answer shape is encoded directly on the resource, not as a
 * nested `answer = { kind = "..." }` field. `DataType` is not
 * exposed at the authoring surface.
 *
 * Discriminated by `kind`:
 *   - `scalar`: text / paragraph / number / integer / boolean / date.
 *   - `radio`: single-select from a list of choices.
 *   - `checkbox`: multi-select with optional min/max.
 *   - `rank`: ranked selection with optional min/max.
 *   - `grid`: the rows and columns of `radioGrid`, `checkboxGrid`,
 *     `numberGrid` and `textGrid`; `columns` is absent on a grid with one
 *     cell per row.
 */
import { z } from "zod";
import {
  ChoiceEntriesSourceSchema,
  type ChoiceEntriesSource,
} from "./choice-source.ts";

export const ScalarKindSchema = z.enum([
  "text",
  "paragraph",
  "number",
  "integer",
  "boolean",
  "date",
]);
export type ScalarKind = z.infer<typeof ScalarKindSchema>;

export type DataType =
  | { kind: "scalar"; scalar: z.infer<typeof ScalarKindSchema> }
  | { kind: "radio"; choices: ChoiceEntriesSource }
  | {
      kind: "checkbox";
      choices: ChoiceEntriesSource;
      min?: number;
      max?: number;
    }
  | {
      kind: "rank";
      choices: ChoiceEntriesSource;
      min?: number;
      max?: number;
    }
  | {
      kind: "grid";
      rows: ChoiceEntriesSource;
      columns?: ChoiceEntriesSource;
    }
  /**
   * Only `textHighlight`'s choice tokens still describe themselves this way;
   * the shape goes when `textHighlight` stops building it.
   */
  | {
      kind: "matrix";
      rows: ChoiceEntriesSource;
      cols: ChoiceEntriesSource;
      answer: { kind: "pickOne" };
    };

export const DataTypeSchema: z.ZodType<DataType> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("scalar"),
      scalar: ScalarKindSchema,
    }),
    z.object({
      kind: z.literal("radio"),
      choices: ChoiceEntriesSourceSchema,
    }),
    z.object({
      kind: z.literal("checkbox"),
      choices: ChoiceEntriesSourceSchema,
      /** Minimum number of selections. Defaults to 0. */
      min: z.number().int().min(0).optional(),
      /** Maximum number of selections. Defaults to unlimited. */
      max: z.number().int().min(1).optional(),
    }),
    z.object({
      kind: z.literal("rank"),
      choices: ChoiceEntriesSourceSchema,
      min: z.number().int().min(0).optional(),
      max: z.number().int().min(1).optional(),
    }),
    z.object({
      kind: z.literal("grid"),
      rows: ChoiceEntriesSourceSchema,
      columns: ChoiceEntriesSourceSchema.optional(),
    }),
  ]),
);
