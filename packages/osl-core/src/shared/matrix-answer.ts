import { DisplayTextSchema } from "./translations.ts";
/**
 * Matrix answer kinds — names every common grid pattern explicitly:
 *   pickOne   — single-select per row; cols are the answer space
 *   pickMany  — multi-select per row; cols are the answer space, with bounds
 *   rate      — per-cell scalar (no sum constraint)
 *   allocate  — per-cell numeric with a row- or col-sum constraint
 */
import { z } from "zod";
import { expressionField } from "./expression.ts";

export type MatrixAnswerKindSpec = {
  kind: "pickOne" | "pickMany" | "rate" | "allocate";
  description: string;
};

/**
 * Authoritative matrix `answer.kind` registry for agent digests and allowlist
 * errors. Keep in sync with `MatrixAnswerSchema` (enforced by unit tests).
 */
export const MATRIX_ANSWER_KINDS: readonly MatrixAnswerKindSpec[] = [
  {
    kind: "pickOne",
    description:
      "For each row, pick ONE column (rating / agree-disagree grids). Requires at least two cols.",
  },
  {
    kind: "pickMany",
    description:
      "For each row, select ANY subset of columns (multi-select grids). Optional per-row `min` / `max`. Never use top-level `manyOf` as answer.kind.",
  },
  {
    kind: "rate",
    description:
      "Each cell is an independent scalar (`integer` | `number` | `boolean`). No sum constraint.",
  },
  {
    kind: "allocate",
    description:
      "Each cell is numeric with a live autosum UI. Declare `rowSum` and/or `colSum` for the summed axis; set `target` only when the sum must equal a value (constant-sum). Omit `target` for display-only AUTOSUM.",
  },
] as const;

export const MATRIX_ANSWER_KIND_NAMES = MATRIX_ANSWER_KINDS.map(
  (entry) => entry.kind,
) as readonly MatrixAnswerKindSpec["kind"][];

const AllocSumSchema = z.object({
  /**
   * When set, the summed axis must equal this value (within `tolerance`).
   * When omitted, the axis still shows a live running total (AUTOSUM) with
   * no must-equal constraint.
   */
  target: z.union([z.number(), expressionField("number")]).optional(),
  tolerance: z.number().optional(),
});

const ValueRangeSchema = z.object({
  min: z.number().optional(),
  max: z.number().optional(),
});

export const MatrixAnswerSchema = z.discriminatedUnion("kind", [
  /** Each row → one column. Single-select rating grid, agree/disagree, etc. */
  z.object({ kind: z.literal("pickOne") }),
  /** Each row → any subset of columns. Multi-select grid. */
  z.object({
    kind: z.literal("pickMany"),
    /** Min selections per row (defaults to 0). */
    min: z.number().int().min(0).optional(),
    /** Max selections per row (defaults to unlimited). */
    max: z.number().int().min(1).optional(),
  }),
  /** Each cell → a scalar value. Per-cell rating, free entry; no sum constraint. */
  z.object({
    kind: z.literal("rate"),
    scalar: z.enum(["integer", "number", "boolean"]),
  }),
  /**
   * Numeric autosum grid. `rowSum` / `colSum` select the summed axis;
   * `target` on those objects is optional (omit for display-only AUTOSUM).
   */
  z
    .object({
      kind: z.literal("allocate"),
      scalar: z.enum(["integer", "number"]),
      rowSum: AllocSumSchema.optional(),
      colSum: AllocSumSchema.optional(),
      valueRange: ValueRangeSchema.optional(),
      prefix: DisplayTextSchema.optional(),
      suffix: DisplayTextSchema.optional(),
    })
    .refine((v) => v.rowSum !== undefined || v.colSum !== undefined, {
      message: "allocate requires at least one of rowSum or colSum",
    }),
]);
export type MatrixAnswer = z.infer<typeof MatrixAnswerSchema>;
