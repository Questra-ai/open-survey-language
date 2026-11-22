/**
 * A `validation` rule: a boolean expression the answer must satisfy, with an
 * optional message shown when it does not. Simple limits (`min`, `max`,
 * `minLength`, `maxLength`, `format`, `pattern`) are plain fields on the
 * elements they apply to, not validation rules.
 */
import { z } from "zod";
import { ContentSchema } from "./content.ts";
import { expressionField } from "./expression.ts";

export const ConstraintSchema = z
  .object({
    expression: expressionField("boolean"),
    message: ContentSchema.optional(),
  })
  .strict();
export type Constraint = z.infer<typeof ConstraintSchema>;
