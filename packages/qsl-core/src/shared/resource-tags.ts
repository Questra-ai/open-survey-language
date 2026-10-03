/**
 * ResourceTags — the shared annotation surface most "real" resources carry.
 *
 * `metadata` / `terminationReason` / `choiceList` carve out their own
 * shapes; most remaining resource kinds mix in this surface so they can
 * carry section/page grouping tags (free-form strings — there is no
 * declared `section` / `page` resource type, just a label), an inline
 * `when` gate, source provenance, and an optional reviewer-facing label.
 */
import { z } from "zod";
import { DocSpanSchema, type DocSpan } from "./doc-span.ts";
import { expressionField, type Expression } from "./expression.ts";

/** Fixed structural placement for customer-template rendering. */
export const FIXED_RESOURCE_SLOTS = ["screener", "main", "closing"] as const;
export type FixedResourceSlot = (typeof FIXED_RESOURCE_SLOTS)[number];

export const FixedResourceSlotSchema = z.enum(FIXED_RESOURCE_SLOTS);

export type ResourceTags = {
  /**
   * Free-form section grouping label (e.g. `"screener"`, `"main"`).
   * Resources sharing the same `section` value are treated as a group;
   * there is no separate declaration anywhere. Plain string — no scope
   * check, no cross-reference.
   *
   * Not matched to customer template markers — use {@link slot} for that.
   */
  section?: string;
  /**
   * Free-form page grouping label (e.g. `"intro"`, `"page1"`). Plain
   * string with the same semantics as `section` — purely for grouping.
   */
  page?: string;
  /**
   * Fixed template placement (`screener` | `main` | `closing`).
   * Omitted means `main`. Independent of any customer template; render
   * places the compiled unit into the identically named `{{slot:*}}` site.
   */
  slot?: FixedResourceSlot;

  when?: Expression;
  source?: DocSpan;
  label?: string;
  /**
   * Minimum seconds the respondent must remain on the screen that shows
   * this resource before advance is allowed. Omitted or `0` means no hold.
   * When multiple resources on the same page set a value, the runtime uses
   * the maximum.
   */
  minDwellSeconds?: number;
};

export const RESOURCE_TAG_FIELDS = {
  section: z.string().optional(),
  page: z.string().optional(),
  slot: FixedResourceSlotSchema.optional(),
  when: expressionField("boolean").optional(),
  source: DocSpanSchema.optional(),
  label: z.string().optional(),
  minDwellSeconds: z.number().int().nonnegative().optional(),
};
