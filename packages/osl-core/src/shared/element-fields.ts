/**
 * Fields every element accepts: its annotations, the page it is placed on (a
 * typed declared-page reference) and the condition under which it applies.
 */
import { ANNOTATION_FIELDS } from "./annotations.ts";
import { z } from "zod";
import { expressionField } from "./expression.ts";
import { PageReferenceSchema } from "./resource-reference.ts";
export const ELEMENT_FIELDS = {
  ...ANNOTATION_FIELDS,
  page: PageReferenceSchema.optional(),
  when: expressionField("boolean").optional(),
};
export type ElementFields = z.infer<z.ZodObject<typeof ELEMENT_FIELDS>>;
