/**
 * Expression sub-language — public barrel.
 *
 * Internal layout:
 *   - `parse.ts`       acorn → internal Node + Node type + AST utilities.
 *   - `serialize.ts`   stringify the AST.
 *   - `render.ts`      write the AST back as expression text.
 *   - `dependencies.ts` AST-based resource dependency collection.
 *   - `members.ts`     registry of `<binding>.<member>` references.
 *   - `functions.ts`   registry of callable expression helpers.
 *   - `globals.ts`     registry of survey-global runtime context.
 */
// Re-exports — public surface.
export { parseExpression } from "./parse.ts";
export type { Node, ParseResult } from "./parse.ts";
export { serialize } from "./serialize.ts";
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
