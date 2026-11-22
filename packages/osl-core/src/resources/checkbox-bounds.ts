/** checkbox-only count rules shared by declarations, defaults and answer validation. */
import { z } from "zod";
type Bounds = { min?: number; max?: number; optional?: boolean };
export function checkCheckboxBounds(bounds: Bounds, ctx: z.RefinementCtx) {
  if (bounds.max !== undefined && (bounds.min ?? 1) > bounds.max)
    ctx.addIssue({
      code: "custom",
      path: ["min"],
      message: "checkbox min must not exceed max",
    });
}
export const checkboxBoundsSchema = z
  .object({
    min: z
      .number()
      .int()
      .positive()
      .optional()
      .describe(
        "Minimum selections for a nonempty answer; defaults to 1. Only optional=true permits zero selections.",
      ),
    max: z.number().int().positive().optional(),
  })
  .superRefine(checkCheckboxBounds);
export function checkboxMinimumSatisfied(
  length: number,
  bounds: Bounds,
): boolean {
  return (
    (length === 0 && bounds.optional === true) || length >= (bounds.min ?? 1)
  );
}
