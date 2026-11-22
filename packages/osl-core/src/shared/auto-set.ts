/**
 * AutoSet: conditional skip-and-bind on a question.
 *
 * `autoSet = { when, value }`: when `when` holds, the question is not
 * shown and its answer is `value`, evaluated in the same scope; otherwise
 * the question is shown as usual. An auto-set answer is answered and not
 * presented. Both fields are expressions.
 *
 * Example: `autoSet = { when = brands.value != null && length(brands.value) == 1, value = brands.value[0] }`
 */
import { z } from "zod";
import { expressionField } from "./expression.ts";

export const AutoSetSchema = z.object({
  when: expressionField("boolean"),
  value: expressionField("resourceValue"),
});
export type AutoSet = z.infer<typeof AutoSetSchema>;
