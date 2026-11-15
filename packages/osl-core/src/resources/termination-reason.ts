import { TRANSLATION_FIELDS } from "../shared/translations.ts";
/**
 * `terminationReason` — declares one entry in the program's termination
 * registry. Every `terminate.code` resolves to one of these by `name`.
 * `disposition` is optional reporting metadata only.
 */
import { z } from "zod";
import { ANNOTATION_FIELDS } from "../shared/annotations.ts";
import { ContentSchema } from "../shared/content.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import type { ResourceKindSpec } from "./registry.ts";

export const TerminationReasonResourceSchema = z.object({
  kind: z.literal("terminationReason"),
  name: IdentifierSchema,
  label: ContentSchema.optional(),
  disposition: z.enum(["complete", "screenOut", "overQuota"]).optional(),
  ...ANNOTATION_FIELDS,
  ...TRANSLATION_FIELDS,
});
export type TerminationReasonResource = z.infer<
  typeof TerminationReasonResourceSchema
>;

export const terminationReasonKind: ResourceKindSpec<TerminationReasonResource> =
  {
    kind: "terminationReason",
    schema: TerminationReasonResourceSchema,
    description:
      "Termination registry entry. Provides a code referenced by `terminate.code` plus reporting metadata.",
    authoring: "named",
    exposes: { presented: false, value: false, answered: false },
    fromHcl(label, body, ctx) {
      const lbl = ctx.readContent(body["label"]);
      const disposition = ctx.stripInterp(body["disposition"]) as
        "complete" | "screenOut" | "overQuota" | undefined;
      return {
        kind: "terminationReason",
        name: label!,
        ...(lbl !== undefined ? { label: lbl } : {}),
        ...(disposition !== undefined ? { disposition } : {}),
      };
    },
    verify(resource, ctx) {
      // Pure dictionary entry; the pre-scan already populated
      // `scope.terminationCodes`. No further checks required — name
      // collisions, if any, are caught by the static parser.
      ctx.scope.declared.set(resource.name, "terminationReason");
    },
  };
