import { inputChoiceBindings } from "./choice-bindings.ts";
/**
 * Input specifications — how an Ask is presented (display-only).
 *
 *   - `widget`: preferred input widget; runtime picks a default if absent.
 *   - `randomize` / `randomizeRows` / `randomizeCols`: ordering strategy, with
 *     boolean / strategy-string shorthand or structured form
 *     (see `RandomizeSpecSchema`).
 *   - `alphabetize`: alphabetical ordering; mutually exclusive with randomize.
 *   - `orderFrom`: programmatic order via an expression returning an array
 *     of choice values. Mutually exclusive with randomize/alphabetize.
 *   - `mask`: input mask for text inputs (email, phone, regex, etc.).
 */
import { z } from "zod";
import { expressionField } from "./expression.ts";

/**
 * Respondent-seeded ordering strategy applied to unlocked choices (and
 * optionally to groups). See `normalizeRandomizeSpec` / `applyRandomizeOrder`.
 *
 *   - `shuffle` — full random permutation (default; historical `true`)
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
 *   - `true`: `{ strategy: 'shuffle' }`, ignoring `Choice.group` tags
 *   - `"flip"` / `"rotate"` (etc.): same flat list semantics as `true`, with
 *       that strategy (still ignores `Choice.group` tags)
 *   - structured `{ strategy?, items?, groups? }`: honor `Choice.group`
 *       partitioning.
 *       `strategy` (default `shuffle`) — algorithm for unlocked sequences
 *       `items: 'shuffle'` (default) — apply strategy within each group
 *           to members that don't have `lockPosition = true`
 *       `items: 'pin'` — keep declared order within groups
 *       `groups: 'shuffle'` (default) — apply strategy to group order
 *       `groups: 'pin'` — keep groups in declared order
 *
 * Choices with `lockPosition = true` keep their slot within the sequence
 * being ordered (whole list when groups are ignored; otherwise within
 * their group). Export codes are unchanged — only display order moves.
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

export const InputSpecSchema = z.object({
  /** Preferred input widget. If absent, runtime picks a default for the type. */
  widget: z
    .enum([
      "radio",
      "checkbox",
      "dropdown",
      "multiselect",
      "textbox",
      "textarea",
      "rank",
      "cardsort",
      "grid",
      "maxdiff",
      "conjoint",
      "texthighlight",
      "slider",
      "numeric",
      "datePicker",
    ])
    .optional(),
  /** Randomize the choice order. See RandomizeSpecSchema. */
  randomize: RandomizeSpecSchema.optional(),
  /** Randomize rows (matrix only). See RandomizeSpecSchema. */
  randomizeRows: RandomizeSpecSchema.optional(),
  /** Randomize columns (matrix only). See RandomizeSpecSchema. */
  randomizeCols: RandomizeSpecSchema.optional(),
  /** Alphabetical ordering (overrides doc order; incompatible with randomize). */
  alphabetize: z.boolean().optional(),
  /**
   * Programmatic order: an expression that evaluates to an array of choice
   * values in the desired display order. Use for the rare case where the
   * order is computed from another question's order via a translation map
   * and `order: 'sourceOrder'` on `fromSelections` doesn't suffice (e.g.
   * source and destination row sets differ but are related by a fixed
   * mapping). Mutually exclusive with `randomize` / `alphabetize` — if
   * present, `orderFrom` wins.
   */
  orderFrom: expressionField("any", {
    bindings: inputChoiceBindings,
  }).optional(),
  /** Input mask for text inputs: email, phone, regex, etc. */
  mask: z
    .object({
      kind: z.enum(["email", "phone", "zip", "regex", "currency"]),
      pattern: z.string().optional(),
    })
    .optional(),
});
export type InputSpec = z.infer<typeof InputSpecSchema>;
