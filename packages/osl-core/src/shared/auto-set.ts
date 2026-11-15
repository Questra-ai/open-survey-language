/**
 * AutoSet — conditional skip-and-bind annotation for `ask` resources.
 *
 * Researcher idiom: "if N=1 reasons are selected upstream, auto-set this
 * answer to that single value; otherwise, ask the respondent which one."
 * Some hosts implement this as always-ask-with-row-filtering (the single
 * row is trivially clicked); a questionnaire treats it as a real skip. The
 * intent is preserved here so a host can implement it either way: a real
 * page skip, or an always-ask with row filtering where conditional skip
 * is unavailable.
 *
 * Runtime semantics: if `when` evaluates true, the ask is NOT presented;
 * the bound value is `value` evaluated in the same scope. Otherwise the
 * ask is presented normally. Both fields are expression strings parsed
 * with the same DSL as `when` and `expression` elsewhere.
 *
 * Example:
 *   autoSet: { when: 'CNTMJR.value < 2', value: 'Q1_NEW[0]' }
 */
import { z } from "zod";
import { expressionField } from "./expression.ts";

export const AutoSetSchema = z.object({
  when: expressionField("boolean"),
  value: expressionField("resourceValue"),
});
export type AutoSet = z.infer<typeof AutoSetSchema>;
