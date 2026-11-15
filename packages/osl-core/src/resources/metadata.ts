import { dynamicField } from "../shared/dynamic-fields.ts";
import { LocaleTagSchema, TRANSLATION_FIELDS } from "../shared/translations.ts";
/**
 * `metadata` — the survey envelope (name, locale, optional sample size).
 *
 * The single anonymous (unlabeled) resource kind. Authored as
 * `metadata { name = "..."; locale = "en-US" }` at the top of the program.
 *
 * `totalRespondents` is the study-wide sample-size goal. Adapters use
 * it for sample-source / fielding configuration, and quota buckets that
 * use `maxPercent` / `minPercent` anchor their percentages against this
 * number — there is no per-quota total.
 */
import { z } from "zod";
import { ANNOTATION_FIELDS } from "../shared/annotations.ts";
import type { ResourceKindSpec } from "./registry.ts";

export const MetadataResourceSchema = z
  .object({
    kind: z.literal("metadata"),
    /** Survey name — free text (NOT an Identifier). */
    name: dynamicField(z.string().min(1), { kind: "text" }),
    /** Source locale: the language the element fields are authored in. */
    locale: z.string().default("en-US"),
    /** Target locales the survey is translated into, besides the source. */
    locales: z.array(LocaleTagSchema).optional(),
    totalRespondents: z.number().int().min(1).optional(),
    ...ANNOTATION_FIELDS,
    ...TRANSLATION_FIELDS,
  })
  .superRefine((resource, ctx) => {
    const seen = new Set<string>();
    resource.locales?.forEach((locale, i) => {
      if (locale === resource.locale)
        ctx.addIssue({
          code: "custom",
          path: ["locales", i],
          message: `locales lists target locales; "${locale}" is the source locale (metadata.locale)`,
        });
      else if (seen.has(locale))
        ctx.addIssue({
          code: "custom",
          path: ["locales", i],
          message: `target locale "${locale}" is listed more than once`,
        });
      seen.add(locale);
    });
  });
export type MetadataResource = z.infer<typeof MetadataResourceSchema>;

export const metadataKind: ResourceKindSpec<MetadataResource> = {
  kind: "metadata",
  schema: MetadataResourceSchema,
  description:
    "Survey envelope: name, source locale, optional target locales, and optional study-wide sample-size goal.",
  authoring: "anonymous",
  exposes: { presented: false, value: false, answered: false },
  hclAttributes: { add: ["name"] },
  fromHcl(_label, body, ctx) {
    const totalRespondents = ctx.toNumber(body["totalRespondents"]);
    const locales = body["locales"];
    if (locales !== undefined && !Array.isArray(locales))
      throw new Error(
        'metadata locales must be a list of target locale tags, for example locales = ["fr", "de"]',
      );
    return {
      kind: "metadata",
      name: ctx.stripInterp(body["name"]) as string,
      locale:
        (ctx.stripInterp(body["locale"]) as string | undefined) ?? "en-US",
      ...(Array.isArray(locales)
        ? {
            locales: locales.map((locale) => ctx.stripInterp(locale) as string),
          }
        : {}),
      ...(totalRespondents !== undefined ? { totalRespondents } : {}),
    };
  },
  // Anonymous study-wide resource — no scope additions, no further checks.
  verify: undefined,
};
