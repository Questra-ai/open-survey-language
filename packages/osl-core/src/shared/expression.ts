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
import { schemaValueType } from "./schema-value-type.ts";
import { dynamicField, type FieldBindings } from "./dynamic-fields.ts";

export const ExpressionSchema = dynamicField(z.string().min(1), {
  kind: "expression",
  expected: "any",
  scope: "resource",
});
export type Expression = z.infer<typeof ExpressionSchema>;

/** Declare the receiving field's static result and lexical implicit parameters. */
export function expressionField(
  expected:
    | import("../expressions/value-types.ts").ValueType
    | "resourceValue"
    | z.ZodType,
  options: { bindings?: FieldBindings } = {},
) {
  const resultSchema = expected instanceof z.ZodType ? expected : undefined;
  return dynamicField(z.string().min(1), {
    kind: "expression",
    expected: resultSchema
      ? schemaValueType(resultSchema)
      : (expected as
          import("../expressions/value-types.ts").ValueType | "resourceValue"),
    scope: "resource",
    ...options,
    ...(resultSchema ? { resultSchema } : {}),
  });
}
