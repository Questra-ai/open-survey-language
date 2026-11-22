/**
 * Shared helpers for resource kinds that nest other resources as native
 * HCL child blocks (`page`, `group`, `forEach`).
 *
 * Keeps scanner / assemble / serialize / verifier recursion from
 * hard-coding each nested kind independently.
 */
import { z } from "zod";
import type { Resource } from "./registry.ts";

export const NESTED_BODY_KINDS = ["page", "group", "forEach"] as const;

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

/**
 * Symbol-keyed property the parser uses to hand off the prebuilt
 * `Resource[]` of a nested body to the kind's `fromHcl`. Authors never see
 * this key: symbols cannot appear in HCL source.
 */
export const NESTED_BODY_KEY: unique symbol = Symbol("nested.children");

/** The prebuilt body the parser attached to a nested block's HCL body. */
export function readNestedBody(body: Record<string, unknown>): Resource[] {
  const children = (body as Record<string | symbol, unknown>)[NESTED_BODY_KEY];
  return Array.isArray(children) ? (children as Resource[]) : [];
}

let resolveResourceSchema: () => z.ZodType<Resource> = () => {
  throw new Error(
    "ResourceSchema is not yet registered. Import `./index.ts` (the resources barrel) before parsing a nested body.",
  );
};

/**
 * Called by `./index.ts` once the resource union is built, so nested bodies
 * resolve their items recursively without a static import cycle.
 */
export function registerNestedBodyResolver(
  fn: () => z.ZodType<Resource>,
): void {
  resolveResourceSchema = fn;
}

/** Any resource, resolved lazily: the item schema of every nested body. */
export const lazyResourceSchema: z.ZodType<Resource> = z.lazy(() =>
  resolveResourceSchema(),
);
