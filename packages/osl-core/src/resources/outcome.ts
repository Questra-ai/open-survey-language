/**
 * `outcome` — declares a way a survey can end. A `terminate` ends the survey
 * with one; a quota with an `outcome` ends it with one when a cell is full.
 *
 *     outcome "underage" {
 *       disposition = "screenOut"
 *       label       = "Under 18"
 *       message     = "Thank you for your interest. This study is for adults only."
 *     }
 *
 * `disposition` is how the ending counts (a complete, a screen-out or an
 * over-quota). `label` names the outcome for reporting and is not translated.
 * `message` is the closing text the respondent reads; it is translated.
 */
import { z } from "zod";
import { ANNOTATION_FIELDS } from "../shared/annotations.ts";
import { ContentSchema } from "../shared/content.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import { defineResource } from "./definition.ts";
import type { Finding, Scope } from "./registry.ts";

export const OutcomeDispositionSchema = z.enum([
  "complete",
  "screenOut",
  "overQuota",
]);
export type OutcomeDisposition = z.infer<typeof OutcomeDispositionSchema>;

export const OutcomeResourceSchema = z.object({
  kind: z.literal("outcome"),
  name: IdentifierSchema,
  disposition: OutcomeDispositionSchema,
  /** Reporting name. Plain text, not offered to translators. */
  label: z.string().min(1).optional(),
  /** Closing message the respondent reads. Translatable. */
  message: ContentSchema.optional(),
  ...ANNOTATION_FIELDS,
});
export type OutcomeResource = z.infer<typeof OutcomeResourceSchema>;

export const outcomeKind = defineResource<OutcomeResource>({
  kind: "outcome",
  schema: OutcomeResourceSchema,
  description:
    "A way the survey can end: its `disposition` (`complete`, `screenOut` or `overQuota`), a reporting `label` and the closing `message`. Named by `terminate.outcome` and `quota.outcome`; it is not read in expressions.",
  authoring: "named",
  members: {},
  fromHcl(label, body, ctx) {
    const disposition = ctx.stripInterp(body["disposition"]);
    const reportingLabel = ctx.stripInterp(body["label"]);
    const message = ctx.readContent(body["message"]);
    return {
      kind: "outcome",
      name: label!,
      ...(disposition !== undefined ? { disposition } : {}),
      ...(reportingLabel !== undefined ? { label: reportingLabel } : {}),
      ...(message !== undefined ? { message } : {}),
    } as OutcomeResource;
  },
});

/**
 * Check that `name` names a declared `outcome` and, when `disposition` is
 * given, that the outcome has that disposition. Every field that names an
 * outcome uses this: `terminate.outcome`, `quota.outcome` and a choice's
 * inline `terminate`. Returns the outcome when the name resolves.
 */
export function checkOutcomeReference(
  name: string,
  path: string,
  scope: Pick<Scope, "outcomes" | "allNames">,
  emit: (finding: Finding) => void,
  options: { disposition?: OutcomeDisposition; owner?: string } = {},
): OutcomeResource | undefined {
  const owner = options.owner ?? "this field";
  const outcome = scope.outcomes.get(name);
  if (outcome === undefined) {
    emit({
      path,
      level: "low",
      reason: scope.allNames.has(name)
        ? `"${name}" is not an outcome; ${owner} must name a declared \`outcome\``
        : `outcome "${name}" is not declared`,
    });
    return undefined;
  }
  if (
    options.disposition !== undefined &&
    outcome.disposition !== options.disposition
  )
    emit({
      path,
      level: "low",
      reason: `outcome "${name}" has the disposition "${outcome.disposition}"; ${owner} must name an outcome whose disposition is "${options.disposition}"`,
    });
  return outcome;
}
