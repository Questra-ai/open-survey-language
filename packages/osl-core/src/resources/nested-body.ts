/**
 * Shared helpers for resource kinds that nest other resources as native
 * HCL child blocks (`forEach`, `group`).
 *
 * Keeps scanner / assemble / serialize / verifier recursion from
 * hard-coding each nested kind independently.
 */
import type { Resource } from "./registry.ts";

export const NESTED_BODY_KINDS = ["forEach", "group"] as const;

export type NestedBodyKind = (typeof NESTED_BODY_KINDS)[number];

export function isNestedBodyKind(kind: string): kind is NestedBodyKind {
  return (NESTED_BODY_KINDS as readonly string[]).includes(kind);
}

export type ResourceWithBody = Extract<Resource, { body: Resource[] }>;

export function hasNestedBody(
  resource: Resource,
): resource is ResourceWithBody {
  return (
    isNestedBodyKind(resource.kind) &&
    Array.isArray((resource as { body?: unknown }).body)
  );
}
