/** Shared resource annotations. Placement is a typed declared-page relationship. */
import { z } from "zod";
import { DocSpanSchema } from "./doc-span.ts";
import { expressionField } from "./expression.ts";
import { PageReferenceSchema } from "./resource-reference.ts";
export const RESOURCE_TAG_FIELDS = {
  page: PageReferenceSchema.optional(),
  when: expressionField("boolean").optional(),
  source: DocSpanSchema.optional(),
  minDwellSeconds: z.number().int().nonnegative().optional(),
};
export type ResourceTags = z.infer<z.ZodObject<typeof RESOURCE_TAG_FIELDS>>;
