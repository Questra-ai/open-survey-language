import { TRANSLATION_FIELDS } from "./translations.ts";
/** Shared resource annotations. Placement is a typed declared-page relationship. */
import { ANNOTATION_FIELDS, AnnotationTagsSchema } from "./annotations.ts";
import { z } from "zod";
import { expressionField } from "./expression.ts";
import { PageReferenceSchema } from "./resource-reference.ts";
export const RESOURCE_TAG_FIELDS = {
  tags: AnnotationTagsSchema.optional(),
  ...ANNOTATION_FIELDS,
  ...TRANSLATION_FIELDS,
  page: PageReferenceSchema.optional(),
  when: expressionField("boolean").optional(),
};
export type ResourceTags = z.infer<z.ZodObject<typeof RESOURCE_TAG_FIELDS>>;
