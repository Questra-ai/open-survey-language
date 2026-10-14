/**
 * DataType — internal answer-shape union retained for `receive.type` and
 * `compute.type` (which describe a typed external/derived binding).
 *
 * Authored input bindings (`scalar`, `oneOf`, `manyOf`, `orderOf`,
 * `matrix`, `maxdiffPick`, `conjointPick`) are TOP-LEVEL resource kinds;
 * their answer shape is encoded directly on the resource, not as a
 * nested `answer = { kind = "..." }` field. `DataType` is no longer
 * exposed at the authoring surface.
 *
 * Discriminated by `kind`:
 *   - `scalar`: text / paragraph / number / integer / boolean / date.
 *   - `oneOf`: single-select from a ChoiceSource.
 *   - `manyOf`: multi-select with optional min/max.
 *   - `orderOf`: ranked selection with optional min/max.
 *   - `matrix`: rows × cols with a MatrixAnswer (pickOne/pickMany/rate/allocate).
 */
import { z } from "zod";
import { ChoiceSourceSchema, type ChoiceSource } from "./choice-source.ts";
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
  | { kind: "oneOf"; choices: ChoiceSource }
  | {
      kind: "manyOf";
      choices: ChoiceSource;
      min?: number;
      max?: number;
    }
  | {
      kind: "orderOf";
      choices: ChoiceSource;
      min?: number;
      max?: number;
    }
  | {
      kind: "matrix";
      rows: ChoiceSource;
      cols: ChoiceSource;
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
      kind: z.literal("oneOf"),
      choices: ChoiceSourceSchema,
    }),
    z.object({
      kind: z.literal("manyOf"),
      choices: ChoiceSourceSchema,
      /** Minimum number of selections. Defaults to 0. */
      min: z.number().int().min(0).optional(),
      /** Maximum number of selections. Defaults to unlimited. */
      max: z.number().int().min(1).optional(),
    }),
    z.object({
      kind: z.literal("orderOf"),
      choices: ChoiceSourceSchema,
      min: z.number().int().min(0).optional(),
      max: z.number().int().min(1).optional(),
    }),
    z.object({
      kind: z.literal("matrix"),
      rows: ChoiceSourceSchema,
      cols: ChoiceSourceSchema,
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
