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

/** Top-level kinds whose brace bodies nest non-resource statement blocks. */
export const STATEMENT_BODY_KINDS = ["function"] as const;

export type StatementBodyKind = (typeof STATEMENT_BODY_KINDS)[number];

export function isStatementBodyKind(kind: string): kind is StatementBodyKind {
  return (STATEMENT_BODY_KINDS as readonly string[]).includes(kind);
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
