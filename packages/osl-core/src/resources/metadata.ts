/**
 * `metadata` — the survey envelope: its name, its source locale, survey-wide
 * respondent controls (`progressBar`, `allowBack`) and the wording of the
 * built-in outcomes.
 *
 * The single anonymous (unlabeled) resource kind, authored at the top of the
 * program:
 *
 *     metadata {
 *       name        = "Commuting habits"
 *       locale      = "en-GB"
 *       progressBar = { position = "top", showPercentage = true }
 *       allowBack   = true
 *       defaultOutcomes = {
 *         screenOut = { label = "Screened out", message = "Thank you for your time." }
 *         complete  = { message = "Thank you for completing the survey!" }
 *       }
 *     }
 *
 * `progressBar` is optional: omitted defers to the host's default; `true`
 * shows a progress bar, `false` hides it, and `{ position, showPercentage }`
 * shows one with those options (`position` is `"top"` or `"bottom"`).
 * `allowBack` is optional: omitted defers to the host's default; `true` lets
 * respondents return to earlier pages and `false` disables going back.
 *
 * `defaultOutcomes` takes only the built-in outcomes as keys: `screenOut`,
 * `complete` and `overQuota`. Each has an optional `label`, plain text for
 * reporting that is never piped or translated, and an optional `message`,
 * content that is piped and translated. A message is the closing text of an
 * exit whose disposition it is, when neither the exit nor a declared outcome
 * it ends with has a message of its own.
 */
import { z } from "zod";
import { ANNOTATION_FIELDS } from "../shared/annotations.ts";
import { ContentSchema } from "../shared/content.ts";
import { dynamicField } from "../shared/dynamic-fields.ts";
import { HclAttributeError } from "../shared/name-reference.ts";
import type { HclMapContext, ResourceKindSpec } from "./registry.ts";
import { defineResource } from "./definition.ts";
import { BUILT_IN_OUTCOME_NAMES } from "./outcome.ts";

/** The wording of one built-in outcome. */
export const DefaultOutcomeSchema = z.strictObject({
  /** Reporting name. Plain text, not offered to translators. */
  label: z.string().min(1).optional(),
  /** Closing message the respondent reads. Translatable. */
  message: ContentSchema.optional(),
});
export type DefaultOutcome = z.infer<typeof DefaultOutcomeSchema>;

/** The built-in outcomes' wording, by outcome name. */
export const DefaultOutcomesSchema = z.strictObject(
  Object.fromEntries(
    BUILT_IN_OUTCOME_NAMES.map((name) => [
      name,
      DefaultOutcomeSchema.optional(),
    ]),
  ) as Record<
    (typeof BUILT_IN_OUTCOME_NAMES)[number],
    z.ZodOptional<typeof DefaultOutcomeSchema>
  >,
  {
    error: (issue) =>
      issue.code === "unrecognized_keys"
        ? `defaultOutcomes has no ${issue.keys.map((key) => `"${key}"`).join(" or ")}: its keys are the built-in outcomes ${BUILT_IN_OUTCOME_NAMES.slice(
            0,
            -1,
          )
            .map((name) => `"${name}"`)
            .join(
              ", ",
            )} and "${BUILT_IN_OUTCOME_NAMES.at(-1)}". To word another way the survey ends, declare an \`outcome\` with its own \`message\``
        : undefined,
  },
);
export type DefaultOutcomes = z.infer<typeof DefaultOutcomesSchema>;

/** Where the progress bar sits on the page. */
export const PROGRESS_BAR_POSITIONS = ["top", "bottom"] as const;
export type ProgressBarPosition = (typeof PROGRESS_BAR_POSITIONS)[number];

/** Detailed progress bar settings on `metadata`. */
export const ProgressBarOptionsSchema = z.strictObject(
  {
    /** Where the progress bar sits on the page: `"top"` or `"bottom"`. */
    position: z.enum(PROGRESS_BAR_POSITIONS).optional(),
    /** Whether to show a percentage beside the bar. */
    showPercentage: z.boolean().optional(),
  },
  {
    error: (issue) =>
      issue.code === "unrecognized_keys"
        ? `progressBar has no ${issue.keys.map((key) => `"${key}"`).join(" or ")}: its keys are "position" and "showPercentage"`
        : undefined,
  },
);
export type ProgressBarOptions = z.infer<typeof ProgressBarOptionsSchema>;

/** Progress bar setting on `metadata`: `true`, `false`, or `{ position?, showPercentage? }`. */
export const ProgressBarSchema = z.union([
  z.boolean(),
  ProgressBarOptionsSchema,
]);
export type ProgressBar = z.infer<typeof ProgressBarSchema>;

export const MetadataResourceSchema = z.object({
  kind: z.literal("metadata"),
  /** Survey name — free text (NOT an Identifier). */
  name: dynamicField(z.string().min(1), { kind: "text" }),
  /** Source locale: the language the element fields are authored in. */
  locale: z.string().default("en-US"),
  /** Whether to show a progress bar, or its position and percentage options; omitted defers to the host. */
  progressBar: ProgressBarSchema.optional(),
  /** Whether respondents may go back to earlier pages; omitted defers to the host. */
  allowBack: z.boolean().optional(),
  /** The wording of the built-in outcomes, by outcome name. */
  defaultOutcomes: DefaultOutcomesSchema.optional(),
  ...ANNOTATION_FIELDS,
});
export type MetadataResource = z.infer<typeof MetadataResourceSchema>;

/**
 * HCL → IR for `defaultOutcomes`: in each entry `label` is plain text and
 * `message` is content. Anything else is left for the schema to report.
 */
function readDefaultOutcomes(raw: unknown, ctx: HclMapContext): unknown {
  if (!ctx.isObject(raw)) return ctx.mapValue(raw);
  return Object.fromEntries(
    Object.entries(raw).map(([name, entry]) => {
      if (!ctx.isObject(entry)) return [name, ctx.mapValue(entry)];
      return [
        name,
        Object.fromEntries(
          Object.entries(entry).map(([key, value]) => [
            key,
            key === "label"
              ? readLabel(value, `defaultOutcomes.${name}.label`, ctx)
              : key === "message"
                ? ctx.readContent(value)
                : ctx.mapValue(value),
          ]),
        ),
      ];
    }),
  );
}

/** A `label` in `defaultOutcomes`, located at the `defaultOutcomes` attribute. */
function readLabel(raw: unknown, field: string, ctx: HclMapContext): unknown {
  try {
    return ctx.readPlainText(raw, field);
  } catch (e) {
    if (!(e instanceof HclAttributeError)) throw e;
    throw new HclAttributeError("defaultOutcomes", e.message, e.fragment);
  }
}

export const metadataKind: ResourceKindSpec<MetadataResource> =
  defineResource<MetadataResource>({
    kind: "metadata",
    schema: MetadataResourceSchema,
    description:
      'Survey envelope: name, source locale, optional `progressBar` (`true`, `false`, or `{ position = "top" | "bottom", showPercentage = true | false }`), optional `allowBack` (`true` or `false`), and `defaultOutcomes`, the wording of the built-in outcomes `screenOut`, `complete` and `overQuota`. Each outcome takes an optional `label`, plain text that is not translated, and an optional `message`, content that is translated; an exit whose disposition it is closes with that message when neither the exit nor a declared outcome it ends with has one.',
    authoring: "anonymous",
    members: {},
    hclAttributes: { add: ["name"] },
    fromHcl(_label, body, ctx) {
      const defaultOutcomes =
        body["defaultOutcomes"] === undefined
          ? undefined
          : readDefaultOutcomes(body["defaultOutcomes"], ctx);
      return {
        kind: "metadata",
        name: ctx.readPlainText(body["name"], "name") as string,
        locale:
          (ctx.stripInterp(body["locale"]) as string | undefined) ?? "en-US",
        ...(body["progressBar"] !== undefined
          ? { progressBar: body["progressBar"] as ProgressBar }
          : {}),
        ...(body["allowBack"] !== undefined
          ? { allowBack: body["allowBack"] as boolean }
          : {}),
        ...(defaultOutcomes !== undefined
          ? { defaultOutcomes: defaultOutcomes as DefaultOutcomes }
          : {}),
      };
    },
    // Anonymous study-wide resource — no scope additions, no further checks.
    verify: undefined,
  });
