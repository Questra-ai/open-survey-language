/**
 * Pipe-reference check — verifies `${expr}` interpolations in
 * Content fields resolve to in-scope bindings.
 *
 * Each `${...}` slot is parsed as a full expression (not just a bare
 * identifier), since HCL's native templating allows arbitrary
 * expressions inside the slot — `${length(Q1.value)}`,
 * `${contains(S5.value, 1) ? "Yes" : "No"}`, `${Q1.selected.label}`. Once
 * parsed, the slot is delegated to `checkExpressionScope` so it runs
 * the same scope check every other expression-typed attribute does.
 */
import { extractContentTemplateSlots } from "../shared/content.ts";
import type { Finding, Scope } from "../resources/registry.ts";
import { checkExpressionScope } from "./expression-checks.ts";

export function checkPipeReferences(
  content: string,
  path: string,
  scope: Scope,
  findings: Finding[],
  opts: { undeclaredIdentifierLevel?: Finding["level"] } = {},
): void {
  if (typeof content !== "string") return;
  const slots = extractContentTemplateSlots(content);
  for (const slot of slots) {
    checkExpressionScope(slot, path, scope, findings, undefined, opts);
  }
}
