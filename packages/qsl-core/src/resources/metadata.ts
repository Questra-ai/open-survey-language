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
import { DocSpanSchema } from "../shared/doc-span.ts";
import type { ResourceKindSpec } from "./registry.ts";

export const MetadataResourceSchema = z.object({
  kind: z.literal("metadata"),
  /** Survey name — free text (NOT an Identifier). */
  name: z.string().min(1),
  locale: z.string().default("en-US"),
  totalRespondents: z.number().int().min(1).optional(),
  source: DocSpanSchema.optional(),
});
export type MetadataResource = z.infer<typeof MetadataResourceSchema>;

export const metadataKind: ResourceKindSpec<MetadataResource> = {
  kind: "metadata",
  schema: MetadataResourceSchema,
  description:
    "Survey envelope: name, locale, and optional study-wide sample-size goal.",
  authoring: "anonymous",
  exposes: { presented: false, value: false, answered: false },
  hclAttributes: { add: ["name"] },
  fromHcl(_label, body, ctx) {
    const totalRespondents = ctx.toNumber(body["totalRespondents"]);
    return {
      kind: "metadata",
      name: ctx.stripInterp(body["name"]) as string,
      locale:
        (ctx.stripInterp(body["locale"]) as string | undefined) ?? "en-US",
      ...(totalRespondents !== undefined ? { totalRespondents } : {}),
    };
  },
  // Anonymous study-wide resource — no scope additions, no further checks.
  verify: undefined,
};
