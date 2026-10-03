/**
 * Scope helpers — case-insensitive recovery for Q-code identifiers.
 *
 * The verifier accepts mismatched casing on Q-shaped identifiers
 * (`q11_new` matches a declared `Q11_NEW`) because authors frequently
 * normalize case in expression positions while preserving the declared
 * shape on resource names.
 */
import type { Resource, Scope } from "../resources/registry.ts";

/** Identifier shape used for case-insensitive scope recovery. */
export const CODE_SHAPE = /^[A-Za-z]+\d+[A-Za-z]?$/;

export function scopeHasName(scope: Scope, id: string): boolean {
  if (scope.declared.has(id)) return true;
  if (!CODE_SHAPE.test(id)) return false;
  const lower = id.toLowerCase();
  for (const declared of scope.declared.keys()) {
    if (declared.toLowerCase() === lower) return true;
  }
  return false;
}

export function scopeLookupKind(
  scope: Scope,
  id: string,
): Resource["kind"] | undefined {
  const direct = scope.declared.get(id);
  if (direct !== undefined) return direct;
  if (!CODE_SHAPE.test(id)) return undefined;
  const lower = id.toLowerCase();
  for (const [name, kind] of scope.declared.entries()) {
    if (name.toLowerCase() === lower) return kind;
  }
  return undefined;
}
