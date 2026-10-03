import { z } from "zod";
import { ContentSchema } from "./content.ts";
import { DocSpanSchema } from "./doc-span.ts";
import { EntryTraceSpecSchema } from "./entry-trace.ts";
import { expressionField } from "./expression.ts";
import { IdentifierSchema } from "./identifier.ts";

/**
 * Choice value — used in expressions AND as the dataset export code.
 *
 * - Strings can be ANY string. Identifier-shaped strings (matching
 *   `IdentifierSchema`'s `^[A-Za-z][A-Za-z0-9_]*$`) can be referenced in
 *   expressions as barewords: `contains(S5, yogurt)`. Strings containing
 *   spaces, hyphens, or other non-identifier characters are still legal
 *   choice values but MUST be referenced in expressions as quoted strings:
 *   `contains(S5, "Semi-retired")`. The same applies when a free-form
 *   string is the canonical bucket name on a derived `compute` choice.
 * - Numbers are referenced as numeric literals: `S2 == 6`.
 * - Booleans are referenced as `true` / `false`.
 *
 * One field replaces the prior `name` + `value` pair. The dataset code IS
 * the in-program identifier — no shadow naming.
 */
export const ChoiceValueSchema = z.union([z.string(), z.number(), z.boolean()]);
export type ChoiceValue = z.infer<typeof ChoiceValueSchema>;

/**
 * Choice-level terminate flag. Optional `code` references a
 * `terminationReason` resource so choice-level terminates share the same
 * reason taxonomy as resource-level `terminate`. Omit `code` if the
 * disposition is purely cosmetic (e.g. the choice is labeled "Terminate"
 * but the actual routing is handled by an upstream rule).
 */
export const ChoiceTerminateSchema = z.object({
  code: IdentifierSchema.optional(),
  message: ContentSchema.optional(),
});
export type ChoiceTerminate = z.infer<typeof ChoiceTerminateSchema>;

/**
 * Choice-level otherSpecify flag. Optional `prompt` is the sub-prompt
 * shown above the free-text input. Optional `entryTrace` enables
 * character-length sampling on that follow-up open end.
 */
export const ChoiceOtherSpecifySchema = z.object({
  prompt: ContentSchema.optional(),
  /** Require nonempty text only when this choice is selected. Omission preserves target defaults. */
  required: z.boolean().optional(),
  entryTrace: EntryTraceSpecSchema.optional(),
});
export type ChoiceOtherSpecify = z.infer<typeof ChoiceOtherSpecifySchema>;

export const ChoiceSchema = z.object({
  /**
   * The canonical identity of this choice — used in expressions, in the
   * dataset codeframe, and as the source-of-truth reference everywhere.
   */
  value: ChoiceValueSchema,
  label: ContentSchema,
  /**
   * Pin this choice to its current index in the `choices` array when the
   * parent input randomizes. The position is implicit — wherever the choice
   * sits in the declared array is where it stays. Replaces the legacy
   * `anchorTop` / `anchorBottom` / `randomizeExempt` trio.
   *
   * Only emit when prose explicitly marks the choice as `(Anchor)`,
   * `(Anchor bottom)`, `(Anchor top)`, `[ANCHOR]`, or `[PN: ANCHOR]`.
   */
  lockPosition: z.literal(true).optional(),
  /** Preselected and non-changeable by the respondent. */
  locked: z.literal(true).optional(),
  /** In a multi-select, selecting this choice clears all others. */
  exclusive: z.literal(true).optional(),
  /** Ends the survey when selected. See `ChoiceTerminate`. */
  terminate: ChoiceTerminateSchema.optional(),
  /** Surfaces a free-text follow-up input. See `ChoiceOtherSpecify`. */
  otherSpecify: ChoiceOtherSpecifySchema.optional(),
  showIf: expressionField("boolean").optional(),
  when: expressionField("boolean").optional(),
  /**
   * Optional grouping tag for grouped randomization. When the surrounding
   * `InputSpec.randomize` is the structured variant, choices with the same
   * `group` are shuffled together (`items: 'shuffle'`) and the groups
   * themselves can be either shuffled or pinned independently.
   */
  group: IdentifierSchema.optional(),
  /** Authored visible heading for this group; omit for grouping without a heading. */
  groupLabel: ContentSchema.optional(),
  source: DocSpanSchema.optional(),
});
export type Choice = z.infer<typeof ChoiceSchema>;
