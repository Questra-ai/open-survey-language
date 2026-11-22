import { inputChoiceBindings } from "./choice-bindings.ts";
/**
 * Input specifications — how an Ask is presented (display-only).
 *
 * Presentation preferences are opaque element `annotations`, owned by the frontend.
 *   - `randomize`: ordering strategy, with boolean / strategy-string
 *     shorthand or structured form (see `RandomizeSpecSchema`).
 *   - `alphabetize`: alphabetical ordering; mutually exclusive with randomize.
 *   - `orderFrom`: programmatic order via an expression returning an array
 *     of choice values. Mutually exclusive with randomize/alphabetize.
 */
import { z } from "zod";
import { expressionField } from "./expression.ts";

/**
 * Respondent-seeded ordering strategy applied to unlocked items. See
 * `normalizeRandomizeSpec` / `applyRandomizeOrder`.
 *
 *   - `shuffle` — full random permutation (default; what `true` means)
 *   - `flip` — document order or exact reverse (≈50/50)
 *   - `rflip` — same binary choice, opposite phase vs `flip`
 *   - `rotate` — cyclic rotate left by respondent ordinal
 *   - `rrotate` — cyclic rotate right by respondent ordinal
 */
export const RandomizeStrategySchema = z.enum([
  "shuffle",
  "flip",
  "rflip",
  "rotate",
  "rrotate",
]);
export type RandomizeStrategy = z.infer<typeof RandomizeStrategySchema>;

/**
 * Randomization spec — boolean shorthand, strategy string, or structured form.
 *
 *   - `false` / undefined: declared document order
 *   - `true`: `{ strategy: 'shuffle' }`
 *   - `"flip"` / `"rotate"` (etc.): the same, with that strategy
 *   - structured `{ strategy?, items?, groups? }`: `strategy` (default
 *       `shuffle`) is the algorithm; `items: 'pin'` keeps the declared order.
 *
 * Items with `locked = true` keep their slot. Export codes are unchanged —
 * only display order moves.
 */
export const RandomizeSpecSchema = z.union([
  z.boolean(),
  RandomizeStrategySchema,
  z.object({
    strategy: RandomizeStrategySchema.optional(),
    items: z.enum(["shuffle", "pin"]).optional(),
    groups: z.enum(["shuffle", "pin"]).optional(),
  }),
]);
export type RandomizeSpec = z.infer<typeof RandomizeSpecSchema>;

export const InputSpecSchema = z
  .object({
    /** Randomize the order. See RandomizeSpecSchema. */
    randomize: RandomizeSpecSchema.optional(),
    /** Alphabetical ordering (overrides doc order; incompatible with randomize). */
    alphabetize: z.boolean().optional(),
    /**
     * Programmatic order: an expression that evaluates to an array of choice
     * values in the desired display order. Use for the rare case where the
     * order is computed from another question's order via a translation map
     * (e.g. source and destination row sets differ but are related by a fixed
     * mapping). Mutually exclusive with `randomize` / `alphabetize` — if
     * present, `orderFrom` wins.
     */
    orderFrom: expressionField("any", {
      bindings: inputChoiceBindings,
    }).optional(),
  })
  .strict();
export type InputSpec = z.infer<typeof InputSpecSchema>;
