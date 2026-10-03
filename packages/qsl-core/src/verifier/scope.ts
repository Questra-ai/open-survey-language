/**
 * Scope helpers — case-insensitive recovery for Q-code identifiers.
 *
 * The verifier accepts mismatched casing on Q-shaped identifiers
 * (`q11_new` matches a declared `Q11_NEW`) because authors frequently
 * normalize case in expression positions while preserving the declared
 * shape on resource names.
 */
import type { Resource, Scope } from "../resources/registry.ts";

export { resolveScopedName } from "../resources/scopes.ts";
import { resolveScopedName } from "../resources/scopes.ts";
export const CODE_SHAPE = /^[A-Za-z]+\d+[A-Za-z]?$/;
export function scopeHasName(scope: Scope, id: string): boolean {
  return resolveScopedName(scope, id) !== undefined;
}
export function scopeLookupKind(
  scope: Scope,
  id: string,
): Resource["kind"] | undefined {
  const name = resolveScopedName(scope, id);
  return name ? scope.declared.get(name) : undefined;
}
