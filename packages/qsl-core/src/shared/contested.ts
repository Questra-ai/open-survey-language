/**
 * Contested annotations.
 *
 * Some prose passages are genuinely ambiguous — a typo, an outdated cross-
 * reference, two conflicting instructions side by side, or a question code
 * the prose reuses for two distinct questions. The "right" answer requires
 * interpretive judgment, and multiple readings are defensible.
 *
 * `contested` annotates a resource node to say "one or more of my fields
 * had a defensible alternate reading". The keys are sub-field names and
 * each entry lists the alternates plus a short reason explaining why the
 * prose was ambiguous. The PRIMARY interpretation is whatever lives at the
 * regular field (e.g. `when: '!S5.contains(6)'`); alternates are consulted
 * by the diff scorer (which credits any alternate expression match as full
 * Band B credit) and the verifier (which surfaces every contested path as
 * a medium-confidence finding for human review).
 *
 * Two key categories:
 *
 *   - **Expression leaves** (`when`, `showIf`, `expression`, `over`,
 *     `filter`, `default`, `orderFrom`, etc.): the alternates are alternate
 *     bare-HCL expressions. The diff scorer credits any alternate match
 *     against the candidate's expression as a Band-B match.
 *
 *   - **`name`**: the alternates are alternate identifier strings. Used
 *     when the prose reuses a code (e.g. "S16" appears twice for two
 *     distinct questions) and the golden disambiguates with an incrementing
 *     letter suffix (`S16` → `S16A`, `S16B`); the alternates list the
 *     original prose code so reviewers can see why the rename happened.
 *     The diff scorer does NOT consult `name` alternates (rename credit
 *     would be ambiguous when two siblings share the same alternate); only
 *     the verifier surfaces it as a medium for review.
 *
 *   - **Content-opaque fields** (e.g. `cross.attributes` when the
 *     questionnaire did not author CBC levels): mark the field contested
 *     with a short reason (often `alternates = ["placeholder"]`). The
 *     primary value remains a valid placeholder so the program compiles;
 *     questionnaire-conversion latent scoring **skips content equality**
 *     for that field on the reference while still requiring the resource
 *     / structural siblings. Authored (non-contested) fields stay
 *     strictly compared.
 *
 * The runtime ignores this field — it has no effect on survey behavior,
 * only on evaluation/triage.
 */
import { z } from "zod";

export const ContestedAnnotationSchema = z.object({
  alternates: z.array(z.string().min(1)).min(1),
  reason: z.string().min(1),
});
export const ContestedAnnotationsSchema = z
  .record(z.string(), ContestedAnnotationSchema)
  .optional();
export type ContestedAnnotation = z.infer<typeof ContestedAnnotationSchema>;
export type ContestedAnnotations = z.infer<typeof ContestedAnnotationsSchema>;
