/**
 * Pipe-reference check — verifies `${expr}` interpolations in
 * Content fields resolve to in-scope bindings.
 *
 * Each `${...}` slot is parsed as a full expression (not just a bare
 * identifier), since HCL's native templating allows arbitrary
 * expressions inside the slot — `${length(Q1.value)}`,
 * `${contains(S5.value, 1) ? "Yes" : "No"}`, `${Q1.selected.label}`. Once
 * parsed, the slot is delegated to `checkExpressionScope` so it runs
 * the same scope check every other expression-typed attribute does. A
 * conditional slot is held as an `%{if …}` directive, whose condition is
 * checked as the test of a conditional.
 */
import {
  extractContentDirectiveConditions,
  extractContentTemplateSlots,
} from "../shared/content.ts";
import { readTextTemplate } from "../expressions/text-slots.ts";
import type { Finding, Scope } from "../resources/registry.ts";
import { checkExpressionScope } from "./expression-checks.ts";
import { checkLoopIndexes } from "./loop-index.ts";

export function checkPipeReferences(
  content: string,
  path: string,
  scope: Scope,
  findings: Finding[],
  opts: { undeclaredIdentifierLevel?: Finding["level"] } = {},
): void {
  if (typeof content !== "string") return;
  // A condition of the text guards the slots it chooses between, so a loop's
  // passes are checked over the text as a whole.
  const template = readTextTemplate(content);
  if (template !== undefined) checkLoopIndexes(template, path, scope, findings);
  const loopIndexesChecked = template !== undefined;
  const slots = extractContentTemplateSlots(content);
  for (const slot of slots) {
    checkExpressionScope(slot, path, scope, findings, undefined, {
      ...opts,
      loopIndexesChecked,
      root: "piped",
    });
  }
  // `${c ? a : b}` is held as `%{if c}…`: its test is checked as one.
  for (const condition of extractContentDirectiveConditions(content))
    checkExpressionScope(condition, path, scope, findings, undefined, {
      ...opts,
      loopIndexesChecked,
      root: "test",
    });
}
