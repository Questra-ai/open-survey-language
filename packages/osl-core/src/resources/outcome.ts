/**
 * `outcome` — declares a way a survey can end. A `terminate` ends the survey
 * with one; a quota with an `outcome` ends it with one when a cell is full.
 *
 * Every survey has two outcomes without declaring them, named after their
 * dispositions: `screenOut`, which a `terminate` with no `outcome` ends with,
 * and `complete`, which finishing the survey without a terminate ends with.
 * An author declares an outcome to count a group of exits separately or to
 * give them their own wording; declaring one named `screenOut` or `complete`
 * is an error.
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

/**
 * The outcomes every survey has without declaring them, by name: each is named
 * after its disposition and has no label or message of its own.
 */
export const BUILT_IN_OUTCOMES: ReadonlyMap<string, OutcomeResource> = new Map(
  (["screenOut", "complete"] as const).map((name) => [
    name,
    { kind: "outcome", name, disposition: name },
  ]),
);

/** The outcome a `terminate` with no `outcome` ends with. */
export const DEFAULT_TERMINATE_OUTCOME = "screenOut";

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
    "A way the survey can end: its `disposition` (`complete`, `screenOut` or `overQuota`), a reporting `label` and the closing `message`. Named by `terminate.outcome` and `quota.outcome`; it is not read in expressions. Every survey also has the built-in outcomes `screenOut` and `complete`, which are never declared.",
  authoring: "named",
  members: {},
  fromHcl(label, body, ctx) {
    const disposition = ctx.stripInterp(body["disposition"]);
    const reportingLabel = ctx.readPlainText(body["label"], "label");
    const message = ctx.readContent(body["message"]);
    return {
      kind: "outcome",
      name: label!,
      ...(disposition !== undefined ? { disposition } : {}),
      ...(reportingLabel !== undefined ? { label: reportingLabel } : {}),
      ...(message !== undefined ? { message } : {}),
    } as OutcomeResource;
  },
  verify(resource, ctx) {
    if (BUILT_IN_OUTCOMES.has(resource.name))
      ctx.emit({
        path: ctx.path,
        level: "low",
        reason: `outcome "${resource.name}" is built in: every survey has the outcomes ${[...BUILT_IN_OUTCOMES.keys()].map((name) => `"${name}"`).join(" and ")} without declaring them. Give this outcome another name`,
      });
    ctx.scope.declared.set(resource.name, "outcome");
  },
});

/**
 * Check that `name` names a declared or built-in `outcome` and, when
 * `disposition` is given, that the outcome has that disposition. Every field
 * that names an outcome uses this: `terminate.outcome`, `quota.outcome` and a
 * choice's inline `terminate`. Returns the outcome when the name resolves.
 */
export function checkOutcomeReference(
  name: string,
  path: string,
  scope: Pick<Scope, "outcomes" | "allNames">,
  emit: (finding: Finding) => void,
  options: { disposition?: OutcomeDisposition; owner?: string } = {},
): OutcomeResource | undefined {
  const owner = options.owner ?? "this field";
  const outcome = scope.outcomes.get(name) ?? BUILT_IN_OUTCOMES.get(name);
  if (outcome === undefined) {
    emit({
      path,
      level: "low",
      reason: scope.allNames.has(name)
        ? `"${name}" is not an outcome; ${owner} must name a declared \`outcome\` or a built-in one (${[...BUILT_IN_OUTCOMES.keys()].map((n) => `\`${n}\``).join(" or ")})`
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
