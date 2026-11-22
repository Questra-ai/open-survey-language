/**
 * Scope helpers. A reference to a name made of letters followed by digits
 * (`q11`) also resolves to a declared name that differs only in case (`Q11`);
 * see `resolveScopedName`.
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
