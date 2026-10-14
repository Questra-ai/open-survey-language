/**
 * SelectionStrategy — algorithms that drive `sample` and `cross` resources.
 *
 * Selection resources own orthogonal axes:
 *
 *   - WHAT to draw from (`items` for `sample`; `attributes` × `levels` for
 *     `cross`).
 *   - HOW MUCH / HOW MANY:
 *     - `sample`: `pickN` × `rounds` (flat-pool selection)
 *     - `cross`: `conceptsPerTask` × `tasksPerVersion` × `versions` (CBC)
 *   - HOW to build the design / draw set (`strategy.algorithm`).
 *   - HOW to assign questionnaire versions at fielding (`versionAssignment`
 *     on `cross` only).
 *
 * Strategies differ between `sample` and `cross` because the underlying
 * problem is different (flat-pool item selection vs. CBC profile
 * generation), so the two kinds carry their own per-kind schemas.
 * `SELECTION_FIELDS` (`pickN`, `rounds`) applies to `sample` only.
 *
 * Output shape contract:
 *   - `sample`: `T[][]` of shape `[rounds][pickN]`
 *   - `cross`: `Tuple[][]` of shape `[tasksPerVersion][conceptsPerTask]`
 * The `assigned` member accessor exposes that array to downstream
 * consumers (`compute`, `quota`, `forEach`, `maxdiffPick`, `conjointPick`).
 */
import { z } from "zod";
import { ExpressionSchema } from "./expression.ts";

// ---------------------------------------------------------------------------
// Shared selection fields (`sample` only)
// ---------------------------------------------------------------------------

/**
 * Field set for flat-pool `sample` resources.
 *
 *   - `pickN`: items per round. Must be >= 1.
 *   - `rounds`: number of rounds. Must be >= 1. `rounds = 1` is the
 *     single-round form (cell rotation, monadic arm assignment); >1 is
 *     the multi-round form (MaxDiff sets).
 */
export const SELECTION_FIELDS = {
  pickN: z.number().int().min(1),
  rounds: z.number().int().min(1).default(1),
};

export type SelectionFields = {
  pickN: number;
  rounds: number;
};

// ---------------------------------------------------------------------------
// `sample` strategies
// ---------------------------------------------------------------------------

/**
 * Strategy for `sample` resources (flat-pool selection).
 *
 *   - `balanced` / `sparse` / `rotational`: design-time item plans
 *     (MaxDiff BIBD, sparse coverage, round-robin).
 *   - `leastFill`: server-side balancing across respondents. `balanceOn`
 *     declares covariates; pass `[]` to balance globally.
 *   - `random`: per-respondent uniform random draw.
 *   - `weighted`: per-respondent draw weighted by each item's `weight`.
 */
export const SampleStrategySchema = z.discriminatedUnion("algorithm", [
  z.object({
    algorithm: z.enum(["balanced", "sparse", "rotational"]),
  }),
  z.object({
    algorithm: z.literal("leastFill"),
    /**
     * Expressions that name the covariates to balance within. Each
     * expression typically references a single binding (`hS2b`, `S3`,
     * `contains(S15, 3)`). Pass `[]` for global least-fill.
     */
    balanceOn: z.array(ExpressionSchema).default([]),
    /** Optional existing quota whose named buckets match item labels.
     *  Balances against all respondents in those quota cells. */
    quotaSheet: z.string().min(1).optional(),
  }),
  z.object({
    algorithm: z.literal("random"),
  }),
  z.object({
    algorithm: z.literal("weighted"),
  }),
]);

export type SampleStrategy = z.infer<typeof SampleStrategySchema>;

// ---------------------------------------------------------------------------
// `cross` strategies
// ---------------------------------------------------------------------------

/**
 * Strategy for `cross` resources — how the CBC design matrix is *built*
 * (orthogonal to fielding; see {@link CrossVersionAssignmentSchema}).
 *
 * Sawtooth CBC algorithms: `balancedOverlap` (default), `completeEnumeration`,
 * `shortcut`, `random`.
 */
export const CrossStrategySchema = z.object({
  algorithm: z
    .enum(["balancedOverlap", "completeEnumeration", "shortcut", "random"])
    .default("balancedOverlap"),
});

export type CrossStrategy = z.infer<typeof CrossStrategySchema>;

/**
 * Fielding / version-assignment policy for `cross` resources — how
 * respondents are mapped onto questionnaire versions of a design.
 * Orthogonal to {@link CrossStrategySchema} (how the design is built).
 *
 *   - `leastFill`: platform least-fills versions across respondents
 *     (e.g. Forsta native DCM). Default when omitted.
 *   - `quota`: version lottery owned by a quota sheet (classic DCM
 *     `ver_*` control surface).
 */
export const CrossVersionAssignmentSchema = z.enum(["leastFill", "quota"]);

export type CrossVersionAssignment = z.infer<
  typeof CrossVersionAssignmentSchema
>;
