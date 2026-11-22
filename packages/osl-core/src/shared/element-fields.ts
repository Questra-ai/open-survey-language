/**
 * Fields every element accepts: its annotations and the condition under
 * which it applies.
 */
import { ANNOTATION_FIELDS } from "./annotations.ts";
import { z } from "zod";
import { expressionField } from "./expression.ts";
export const ELEMENT_FIELDS = {
  ...ANNOTATION_FIELDS,
  when: expressionField("boolean").optional(),
};
export type ElementFields = z.infer<z.ZodObject<typeof ELEMENT_FIELDS>>;
