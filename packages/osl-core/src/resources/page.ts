import { TRANSLATION_FIELDS } from "../shared/translations.ts";
import {
  ANNOTATION_FIELDS,
  AnnotationTagsSchema,
} from "../shared/annotations.ts";
import { z } from "zod";
import { IdentifierSchema } from "../shared/identifier.ts";
import { defineResource } from "./definition.ts";
import { pageOutputs } from "./page-timing.ts";
/**
 * Pages have no ordering attribute: a page sits in the survey where it is
 * declared. Reported for an authored `after` and for a normalized page that
 * still carries one.
 * @public
 */
export const PAGE_AFTER_MESSAGE =
  "`after` is not a page attribute; pages are ordered by where they are declared — remove `after` and move this page declaration to where the page belongs in the survey";
/** @public */
export const PageResourceSchema = z
  .object(
    {
      kind: z.literal("page"),
      name: IdentifierSchema,
      tags: AnnotationTagsSchema.optional(),
      ...ANNOTATION_FIELDS,
      ...TRANSLATION_FIELDS,
    },
    {
      error: (issue) =>
        issue.code === "unrecognized_keys" && issue.keys.includes("after")
          ? PAGE_AFTER_MESSAGE
          : undefined,
    },
  )
  .strict();
/** @public */
export type PageResource = z.infer<typeof PageResourceSchema>;
export const pageKind = defineResource<PageResource>({
  kind: "page",
  schema: PageResourceSchema,
  authoring: "named",
  description:
    "Declared page. Elements join it with page = name.id. The page sits in the survey where it is declared.",
  members: pageOutputs,
  outputPolicy: "closed",
  fromHcl(name, body, ctx) {
    return PageResourceSchema.parse({
      ...(ctx.mapValue(body) as Record<string, unknown>),
      kind: "page",
      name: name!,
    });
  },
});
