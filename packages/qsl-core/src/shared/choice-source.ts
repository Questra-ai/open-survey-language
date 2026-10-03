import { choiceSourceBindings } from "./choice-bindings.ts";
/**
 * Choice sources — where an Ask's choices come from.
 *
 *   - `static`: an inline list of Choices.
 *   - `fromSelections`: carry selected answer options forward from another
 *     input, with optional source-order alignment and filter predicate.
 *   - `fromList`: splice in a reusable list declared as a top-level
 *     `choiceList` resource.
 *   - `expression`: an expression that evaluates to an array of choices.
 *
 * Filter predicates accept an implicit single-arg `choice` parameter, with
 * common alternates `c` / `item`. The expression normalizer canonicalizes
 * the param name to `choice`. See `src/expressions/`.
 */
import { z } from "zod";
import { ChoiceSchema } from "./choice.ts";
import { expressionField } from "./expression.ts";
import { IdentifierSchema } from "./identifier.ts";

export type ChoiceSourceKindSpec = {
  kind: "static" | "fromSelections" | "fromList" | "expression";
  description: string;
};

/**
 * Authoritative ChoiceSource `kind` registry for agent digests and allowlist
 * errors. Keep in sync with `ChoiceSourceSchema` (enforced by unit tests).
 */
export const CHOICE_SOURCE_KINDS: readonly ChoiceSourceKindSpec[] = [
  {
    kind: "static",
    description:
      'Inline choice list: `choices = { kind = "static", choices = [{ value, label }, ...] }` (array shorthand also allowed).',
  },
  {
    kind: "fromSelections",
    description:
      "Carry forward selected options from another input via `sourceName` (optional `order` / `filter`).",
  },
  {
    kind: "fromList",
    description:
      "Reference a top-level `choiceList` resource by `listName` (optional `filter`).",
  },
  {
    kind: "expression",
    description:
      "Dynamic choice array from a bare HCL `expression` that evaluates to Choice-shaped values.",
  },
] as const;

export const CHOICE_SOURCE_KIND_NAMES = CHOICE_SOURCE_KINDS.map(
  (entry) => entry.kind,
) as readonly ChoiceSourceKindSpec["kind"][];

/**
 * Ordering options for `fromSelections`. They capture the canonical
 * follow-up idiom: ask the respondent about each item they selected upstream,
 * typically in the same order they saw it.
 *
 *   - `order`: how the carried-forward choices should be ordered.
 *       'sourceOrder' — exact same order shown to the respondent on the
 *                       source input (preserving any randomization applied
 *                       there). This is the typical follow-up idiom.
 *       'random'      — independently re-randomize on this ask
 *       'docOrder'    — declared document order; defer to the surrounding
 *                       `InputSpec.randomize` for any shuffling. Default.
 */
export const SelectionSourceAlignSchema = z.object({
  order: z.enum(["sourceOrder", "random", "docOrder"]).optional(),
});
export type SelectionSourceAlign = z.infer<typeof SelectionSourceAlignSchema>;

export const ChoiceSourceSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("static"),
    choices: z.array(ChoiceSchema),
  }),
  z.object({
    kind: z.literal("fromSelections"),
    /** Source input by name. The current choices become that input's selected options. */
    sourceName: IdentifierSchema,
    /**
     * Carry-forward ordering. When omitted, the source's declared document
     * order is used and any display randomization belongs to the consuming
     * input's `InputSpec`.
     */
    align: SelectionSourceAlignSchema.optional(),
    /**
     * Shorthand for `align.order` in HCL and object literals. Kept at the root
     * because `fromSelections` has no `align.selection` dimension.
     */
    order: z.enum(["sourceOrder", "random", "docOrder"]).optional(),
    /** Optional filter expression: choice => boolean. Applied AFTER selection. */
    filter: expressionField(z.boolean(), {
      bindings: choiceSourceBindings,
    }).optional(),
  }),
  z.object({
    kind: z.literal("fromList"),
    /**
     * Reference to a reusable choice list declared as a top-level
     * `choiceList` resource. The IR's analogue of Decipher's
     * `<define>` + `<insert>` and ConfirmIt's reusable lists.
     */
    listName: IdentifierSchema,
    /** Optional filter expression: choice => boolean */
    filter: expressionField(z.boolean(), {
      bindings: choiceSourceBindings,
    }).optional(),
  }),
  z.object({
    kind: z.literal("expression"),
    /** Must evaluate to an array of Choice-shaped values. */
    expression: expressionField(z.array(ChoiceSchema)),
  }),
]);
export type ChoiceSource = z.infer<typeof ChoiceSourceSchema>;
