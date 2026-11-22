/**
 * Expression sub-language — public barrel.
 *
 * Internal layout:
 *   - `parse.ts`       acorn → internal Node + Node type + AST utilities.
 *   - `serialize.ts`   stringify the AST as a normal-form key.
 *   - `normalize.ts`   purely structural rewrite rules (no env).
 *   - `env.ts`         env-aware rules (defs, length lower bounds,
 *                       single-select contains, anchor chains).
 *   - `dependencies.ts` AST-based resource dependency collection.
 *   - `members.ts`     registry of `<binding>.<member>` references.
 *   - `functions.ts`   registry of callable expression helpers.
 *   - `globals.ts`     registry of survey-global runtime context.
 */
import type { Expression } from "../shared/expression.ts";
import { parseExpression } from "./parse.ts";
import { serialize } from "./serialize.ts";
import { normalize } from "./normalize.ts";
import { normalizeWithEnv, type EquivalenceEnv } from "./env.ts";

// Re-exports — public surface.
export { parseExpression, parseExpressionForDef } from "./parse.ts";
export type { Node, ParseResult } from "./parse.ts";
export { serialize } from "./serialize.ts";
export { normalize } from "./normalize.ts";
export { normalizeWithEnv } from "./env.ts";
export type { EquivalenceEnv } from "./env.ts";
export {
  collectExpressionDependencies,
  referencedRootIdentifiers,
} from "./dependencies.ts";
export { expressionDepth } from "./depth.ts";

// Registries — the discoverable surface for "what can I write inside an expression?".
export {
  EXPRESSION_MEMBERS,
  type ExpressionMemberSpec,
  getExpressionMember,
  resourceKindExposesMember,
  resourceMembers,
} from "./members.ts";
export {
  STANDARD_FUNCTIONS,
  ALL_EXPRESSION_FUNCTIONS,
  FILE_MEMBERS,
  FILE_VALUE_TYPE,
  type ExpressionFunctionSpec,
} from "./functions.ts";
export {
  SESSION_ROOT,
  SESSION_MEMBER_SPECS,
  SESSION_GROUPS,
  SESSION_VALUE_TYPE,
  sessionFieldsUnder,
  sessionReadIssue,
  SURVEY_GLOBALS,
  type SessionMemberSpec,
} from "./globals.ts";

const EMPTY_ENV: EquivalenceEnv = {};

export function areEquivalent(
  a: Expression,
  b: Expression,
  env: EquivalenceEnv = EMPTY_ENV,
): boolean {
  const pa = parseExpression(a);
  const pb = parseExpression(b);
  if (!pa.ok || !pb.ok) {
    // Fall back to string equality
    return a.trim() === b.trim();
  }
  return (
    serialize(normalizeWithEnv(pa.node, env)) ===
    serialize(normalizeWithEnv(pb.node, env))
  );
}

/**
 * Decompose an expression into its top-level `&&` conjuncts. Returns the
 * normalized serialization of each conjunct, in the order they appear after
 * normalization (which sorts logical-chain children commutatively, so the
 * order is stable and canonical).
 *
 * For an expression that isn't a top-level `&&`, returns a single-element
 * list with the normalized serialization. For unparseable inputs, returns
 * the trimmed source as a single element.
 */
export function splitAndClauses(expr: Expression): string[] {
  const parsed = parseExpression(expr);
  if (!parsed.ok) return [expr.trim()];
  const normalized = normalize(parsed.node);
  if (normalized.t === "log" && normalized.op === "&&") {
    return normalized.children.map(serialize);
  }
  return [serialize(normalized)];
}
