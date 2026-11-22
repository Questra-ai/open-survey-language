/**
 * DataType — internal answer-shape union retained for `param.type` and
 * `var.type` (which describe a typed external/derived binding).
 *
 * Authored input bindings (the typed inputs, `radio`, `checkbox`, `rank`,
 * `matrix`, `maxdiff`, `conjoint`) are TOP-LEVEL resource kinds;
 * their answer shape is encoded directly on the resource, not as a
 * nested `answer = { kind = "..." }` field. `DataType` is not
 * exposed at the authoring surface.
 *
 * Discriminated by `kind`:
 *   - `scalar`: text / paragraph / number / integer / boolean / date.
 *   - `radio`: single-select from a list of choices.
 *   - `checkbox`: multi-select with optional min/max.
 *   - `rank`: ranked selection with optional min/max.
 *   - `matrix`: rows × cols with a MatrixAnswer (pickOne/pickMany/rate/allocate).
 */
import { z } from "zod";
import {
  ChoiceEntriesSourceSchema,
  type ChoiceEntriesSource,
} from "./choice-source.ts";
import { ContentSchema, type Content } from "./content.ts";
import { MatrixAnswerSchema, type MatrixAnswer } from "./matrix-answer.ts";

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
      kind: "matrix";
      rows: ChoiceEntriesSource;
      cols: ChoiceEntriesSource;
      answer: MatrixAnswer;
      endLabels?: {
        row?: { left?: Content; right?: Content };
        col?: { top?: Content; bottom?: Content };
      };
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
      kind: z.literal("matrix"),
      rows: ChoiceEntriesSourceSchema,
      cols: ChoiceEntriesSourceSchema,
      answer: MatrixAnswerSchema,
      /** Bipolar end labels (e.g. "Strongly disagree" / "Strongly agree"). */
      endLabels: z
        .object({
          row: z
            .object({
              left: ContentSchema.optional(),
              right: ContentSchema.optional(),
            })
            .optional(),
          col: z
            .object({
              top: ContentSchema.optional(),
              bottom: ContentSchema.optional(),
            })
            .optional(),
        })
        .optional(),
    }),
  ]),
);
