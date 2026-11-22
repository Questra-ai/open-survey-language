/**
 * Optional "no answer" sentinel attached to an Ask — the IR's first-class
 * "Don't know" / "Refuse" / "Prefer not to answer" affordance.
 *
 * This keeps the sentinel OUT of the answer-space `Choice` list (which
 * conflated the answer with a sentinel in earlier IR revisions) and gives
 * adapters a clear signal: render this as a separate "no answer" affordance
 * at the bottom of the input, not as another option in the answer set.
 *
 * Stored alongside the main answer in the dataset as a separate column
 * keyed by `code`. Selecting it bypasses validation by default (override
 * via `optional: false` if the noAnswer choice should still satisfy
 * required-field semantics like "≥1 selection on a checkbox").
 */
import { z } from "zod";
import { ContentSchema, type Content } from "./content.ts";
import { IdentifierSchema, type Identifier } from "./identifier.ts";

export type NoAnswer = {
  /** Researcher-facing identifier; appears in the dataset. */
  code: Identifier;
  /** Respondent-facing label, e.g. "Don't know", "Prefer not to answer". */
  label: Content;
  /** Whether selecting noAnswer satisfies validation constraints. Defaults true. */
  optional?: boolean;
};

export const NoAnswerSchema = z.object({
  code: IdentifierSchema,
  label: ContentSchema,
  optional: z.boolean().optional(),
});
