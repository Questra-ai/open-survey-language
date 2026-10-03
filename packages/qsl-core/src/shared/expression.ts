/**
 * Expression strings are parsed by acorn into a JS-subset AST and
 * type-checked against the survey's bound names at compile time.
 * We store them as source strings for readability and simple diffing;
 * equivalence is computed on the parsed AST.
 *
 * The expression sub-language (member access, builtin functions, runtime
 * globals) is documented in `src/expressions/` — see in particular
 * `members.ts` and `functions.ts` for what may appear inside an
 * expression string.
 */
import { z } from "zod";

export const ExpressionSchema = z.string().min(1);
export type Expression = z.infer<typeof ExpressionSchema>;
