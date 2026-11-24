/**
 * `outcome` — declares a way a survey can end. A `terminate` ends the survey
 * with one; a quota with an `outcome` ends it with one when a cell is full.
 *
 * Every survey has three built-in outcomes, each named after its disposition:
 * `screenOut`, which a `terminate` with no `outcome` ends with, `complete`,
 * which finishing the survey without an earlier outcome ends with, and `overQuota`.
 * They are never declared: declaring an outcome named after one is an error.
 * Their wording is given in `metadata.defaultOutcomes`. An author declares an
 * outcome to count a group of exits separately or to give them their own
 * wording.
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

/** The names of the built-in outcomes: each is also its disposition. */
export const BUILT_IN_OUTCOME_NAMES = [
  "screenOut",
  "complete",
  "overQuota",
] as const satisfies readonly OutcomeDisposition[];

/**
 * The outcomes every survey has without declaring them, by name: each is
 * named after its disposition and has no label or message of its own. Their
 * wording is in `metadata.defaultOutcomes`.
 */
export const BUILT_IN_OUTCOMES: ReadonlyMap<string, OutcomeResource> = new Map(
  BUILT_IN_OUTCOME_NAMES.map((name) => [
    name,
    { kind: "outcome", name, disposition: name },
  ]),
);

/** What ends a respondent with each built-in outcome. */
export const BUILT_IN_OUTCOME_ROLES: Readonly<
  Record<(typeof BUILT_IN_OUTCOME_NAMES)[number], string>
> = {
  screenOut:
    "A `terminate`, or a choice's `terminate`, that names no outcome ends with it, as does one that names `screenOut`.",
  complete:
    "A respondent who finishes the survey without an earlier outcome ends with it, as does a terminate that names `complete`.",
  overQuota:
    "A quota that names `overQuota` ends a respondent who matches a full cell with it, as does a terminate that names it. A quota with no `outcome` never ends anyone.",
};

/** Whether `name` is the name of a built-in outcome. */
export function isBuiltInOutcomeName(name: string): name is OutcomeDisposition {
  return BUILT_IN_OUTCOMES.has(name);
}

/** The built-in outcome names, written as a list: `a`, `b` or `c`. */
function listBuiltInOutcomes(conjunction: "and" | "or" = "or"): string {
  const names = BUILT_IN_OUTCOME_NAMES.map((name) => `\`${name}\``);
  return `${names.slice(0, -1).join(", ")} ${conjunction} ${names.at(-1)}`;
}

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
    "A way the survey can end: its `disposition` (`complete`, `screenOut` or `overQuota`), a reporting `label` and the closing `message`. Named by `mark.outcome`, `terminate.outcome`, `quota.outcome` and a choice's `terminate`; it is not read in expressions. Every survey also has the built-in outcomes `screenOut`, `complete` and `overQuota`, which are never declared; `metadata.defaultOutcomes` gives them their wording.",
  authoring: "named",
  members: {},
  fromHcl(label, body, ctx) {
    const written = ctx.stripInterp(body["disposition"]);
    // An outcome named after a built-in one takes a missing disposition from
    // its name, so the verifier reports the name, and where the built-in
    // outcome's wording goes, rather than the missing field.
    const disposition =
      written === undefined &&
      label !== undefined &&
      isBuiltInOutcomeName(label)
        ? label
        : written;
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
    if (isBuiltInOutcomeName(resource.name))
      ctx.emit({
        path: ctx.path,
        level: "low",
        reason: `outcome "${resource.name}" is built in: every survey has the outcomes ${listBuiltInOutcomes("and")} without declaring them. Give its wording in \`metadata\` as \`defaultOutcomes = { ${resource.name} = { message = "…" } }\`, or give this outcome another name to count these exits separately`,
      });
    ctx.scope.declared.set(resource.name, "outcome");
  },
});

/**
 * Check that `name` names a declared or built-in `outcome` and, when
 * `disposition` is given, that the outcome has that disposition. Every field
 * that names an outcome uses this: `terminate.outcome`, `quota.outcome` and a
 * choice's inline `terminate`. Returns the outcome when the name resolves.
 * A built-in name always names the built-in outcome, as it does when the
 * survey runs.
 */
export function checkOutcomeReference(
  name: string,
  path: string,
  scope: Pick<Scope, "outcomes" | "allNames">,
  emit: (finding: Finding) => void,
  options: { disposition?: OutcomeDisposition; owner?: string } = {},
): OutcomeResource | undefined {
  const owner = options.owner ?? "this field";
  const outcome = BUILT_IN_OUTCOMES.get(name) ?? scope.outcomes.get(name);
  if (outcome === undefined) {
    emit({
      path,
      level: "low",
      reason: scope.allNames.has(name)
        ? `"${name}" is not an outcome; ${owner} must name a declared \`outcome\` or a built-in one (${listBuiltInOutcomes()})`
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
