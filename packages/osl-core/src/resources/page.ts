import { TRANSLATION_FIELDS } from "../shared/translations.ts";
import {
  ANNOTATION_FIELDS,
  AnnotationTagsSchema,
} from "../shared/annotations.ts";
import { z } from "zod";
import { IdentifierSchema } from "../shared/identifier.ts";
import { defineResource } from "./definition.ts";
import { pageOutputs } from "./page-timing.ts";
/** @public */
export const PageResourceSchema = z
  .object({
    kind: z.literal("page"),
    name: IdentifierSchema,
    tags: AnnotationTagsSchema.optional(),
    ...ANNOTATION_FIELDS,
    ...TRANSLATION_FIELDS,
  })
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
  fromHcl(name, body, ctx) {
    return PageResourceSchema.parse({
      ...(ctx.mapValue(body) as Record<string, unknown>),
      kind: "page",
      name: name!,
    });
  },
});
