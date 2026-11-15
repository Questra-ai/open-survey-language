import { TRANSLATION_FIELDS } from "../shared/translations.ts";
import {
  ANNOTATION_FIELDS,
  AnnotationTagsSchema,
} from "../shared/annotations.ts";
import { z } from "zod";
import { IdentifierSchema } from "../shared/identifier.ts";
import {
  resourceReferenceSchema,
  readResourceReference,
} from "../shared/resource-reference.ts";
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
    after: resourceReferenceSchema("page", "order").optional(),
  })
  .strict();
/** @public */
export type PageResource = z.infer<typeof PageResourceSchema>;
export const pageKind = defineResource<PageResource>({
  kind: "page",
  schema: PageResourceSchema,
  authoring: "named",
  description:
    "Declared page. Resources reference it with page = name.id; optional after = other.id declares static ordering.",
  members: pageOutputs,
  outputPolicy: "closed",
  fromHcl(name, body, ctx) {
    return PageResourceSchema.parse({
      ...(ctx.mapValue(body) as Record<string, unknown>),
      kind: "page",
      name: name!,
      ...(body.after !== undefined
        ? { after: readResourceReference(body.after, "page") }
        : {}),
    });
  },
});
