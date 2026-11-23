import { dynamicField } from "../shared/dynamic-fields.ts";
/**
 * `metadata` — the survey envelope: its name and source locale.
 *
 * The single anonymous (unlabeled) resource kind. Authored as
 * `metadata { name = "..."; locale = "en-US" }` at the top of the program.
 */
import { z } from "zod";
import { ANNOTATION_FIELDS } from "../shared/annotations.ts";
import type { ResourceKindSpec } from "./registry.ts";
import { defineResource } from "./definition.ts";

export const MetadataResourceSchema = z.object({
  kind: z.literal("metadata"),
  /** Survey name — free text (NOT an Identifier). */
  name: dynamicField(z.string().min(1), { kind: "text" }),
  /** Source locale: the language the element fields are authored in. */
  locale: z.string().default("en-US"),
  ...ANNOTATION_FIELDS,
});
export type MetadataResource = z.infer<typeof MetadataResourceSchema>;

export const metadataKind: ResourceKindSpec<MetadataResource> =
  defineResource<MetadataResource>({
    kind: "metadata",
    schema: MetadataResourceSchema,
    description: "Survey envelope: name and source locale.",
    authoring: "anonymous",
    members: {},
    hclAttributes: { add: ["name"] },
    fromHcl(_label, body, ctx) {
      return {
        kind: "metadata",
        name: ctx.readPlainText(body["name"], "name") as string,
        locale:
          (ctx.stripInterp(body["locale"]) as string | undefined) ?? "en-US",
      };
    },
    // Anonymous study-wide resource — no scope additions, no further checks.
    verify: undefined,
  });
