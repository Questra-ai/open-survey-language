/**
 * Validation constraints attached to an Ask. Each constraint is one of:
 *   - `min` / `max`: numeric bound (literal or expression).
 *   - `length`: string length bounds.
 *   - `regex`: pattern match with optional message.
 *   - `expression`: arbitrary predicate, with optional message.
 */
import { z } from "zod";
import { ContentSchema } from "./content.ts";
import { expressionField } from "./expression.ts";

export const ConstraintSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("min"),
    value: z.union([z.number(), expressionField("number")]),
  }),
  z.object({
    kind: z.literal("max"),
    value: z.union([z.number(), expressionField("number")]),
  }),
  z.object({
    kind: z.literal("length"),
    min: z.number().int().min(0).optional(),
    max: z.number().int().min(1).optional(),
  }),
  z.object({
    kind: z.literal("regex"),
    pattern: z.string(),
    message: ContentSchema.optional(),
  }),
  z.object({
    kind: z.literal("expression"),
    expression: expressionField("boolean"),
    message: ContentSchema.optional(),
  }),
]);
export type Constraint = z.infer<typeof ConstraintSchema>;
