/** Shared resource annotations. Placement is a typed declared-page relationship. */
import { AnnotationTagsSchema } from "./annotations.ts";
import { z } from "zod";
import { expressionField } from "./expression.ts";
import { PageReferenceSchema } from "./resource-reference.ts";
export const RESOURCE_TAG_FIELDS = {
  tags: AnnotationTagsSchema.optional(),
  page: PageReferenceSchema.optional(),
  when: expressionField("boolean").optional(),
  minDwellSeconds: z.number().int().nonnegative().optional(),
};
export type ResourceTags = z.infer<z.ZodObject<typeof RESOURCE_TAG_FIELDS>>;
