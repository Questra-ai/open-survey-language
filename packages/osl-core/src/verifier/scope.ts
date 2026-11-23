/**
 * Scope helpers. Names are case-sensitive: a reference resolves only to a
 * name declared exactly as it is written; see `resolveScopedName`.
 */
import type { Resource, Scope } from "../resources/registry.ts";

export { resolveScopedName } from "../resources/scopes.ts";
import { resolveScopedName } from "../resources/scopes.ts";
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
