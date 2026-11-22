/**
 * `skip` — a conditional jump forward to a later question, screen or page.
 *
 *     skip "afterQ5" {
 *       when = Q5.value == 2
 *       to   = Q9
 *     }
 *
 * `to` names the destination (a reference, not a quoted string): a
 * question, a `display` or a `page`, which the skip lands on. The elements a
 * skip passes over are shown only when its `when` is false;
 * without `when` they are never shown.
 */
import { z } from "zod";
import { ANNOTATION_FIELDS } from "../shared/annotations.ts";
import { expressionField } from "../shared/expression.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import { readNameReference } from "../shared/name-reference.ts";
import { defineResource } from "./definition.ts";
import type { Resource } from "./registry.ts";
import type { ResourceScopeIndex } from "./scopes.ts";
import { isValidSkipTargetKind } from "./skip-targets.ts";

export const SkipResourceSchema = z.object({
  kind: z.literal("skip"),
  name: IdentifierSchema,
  when: expressionField("boolean").optional(),
  /** The later question, display or page the skip goes to, by name. */
  to: IdentifierSchema,
  ...ANNOTATION_FIELDS,
});
export type SkipResource = z.infer<typeof SkipResourceSchema>;

export const skipKind = defineResource<SkipResource>({
  kind: "skip",
  schema: SkipResourceSchema,
  description:
    "Jumps forward to a later question, display or page (`to`, a reference) when `when` holds; the elements it passes over are shown only when `when` is false.",
  authoring: "named",
  members: {},
  toHcl(resource, ctx) {
    return ctx.block(
      Object.entries(resource)
        .filter(
          ([key, value]) =>
            key !== "kind" && key !== "name" && value !== undefined,
        )
        .map(([key, value]) =>
          key === "to"
            ? ctx.expression(key, resource.to)
            : ctx.attribute(key, value),
        ),
    );
  },
  fromHcl(label, body, ctx) {
    const when = ctx.unwrapRuntimeExpression(body["when"], "when");
    return {
      kind: "skip",
      name: label!,
      ...(when !== undefined ? { when } : {}),
      ...(body["to"] !== undefined
        ? {
            to: readNameReference(
              body["to"],
              "to",
              "a later question, display or page",
              "Q9",
            ),
          }
        : {}),
    } as SkipResource;
  },
  verify(resource, ctx) {
    const path = `${ctx.path}.to`;
    const index = ctx.scope.resourceScopes;
    const target = index?.resources.get(resource.to);
    if (!ctx.scope.allNames.has(resource.to)) {
      ctx.emit({
        path,
        level: "low",
        reason: `skip destination "${resource.to}" is not declared`,
      });
    } else if (target === undefined || index === undefined) {
      // Without the scope index the destination's kind and place are unknown.
    } else if (!isValidSkipTargetKind(target.kind)) {
      ctx.emit({
        path,
        level: "low",
        reason: `skip destination "${resource.to}" is not a question, display or page: it names a \`${target.kind}\``,
      });
    } else {
      const from = flowPosition(ctx.path);
      const to = flowPosition(index.resourcePaths.get(target) ?? "");
      if (to !== undefined && from !== undefined && compare(to, from) < 0)
        ctx.emit({
          path,
          level: "low",
          reason: `skip destination "${resource.to}" comes before the skip; a skip only jumps forward`,
        });
      const reordered =
        randomizedGroupAround(ctx.path, index) ??
        randomizedGroupAround(index.resourcePaths.get(target) ?? "", index);
      if (reordered !== undefined)
        ctx.emit({
          path,
          level: "low",
          reason: `a skip cannot jump into, out of or within group "${reordered}", whose order is randomized: "further on" has no fixed meaning there`,
        });
    }
    ctx.scope.declared.set(resource.name, "skip");
  },
});

/** `program[2].body[0]` → `[2, 0]`: the element's place in document order. */
function flowPosition(path: string): number[] | undefined {
  if (!path.startsWith("program[")) return undefined;
  return [...path.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
}

function compare(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++)
    if (a[i] !== b[i]) return a[i]! - b[i]!;
  return a.length - b.length;
}

/** The innermost randomized `group` that contains the element at `path`. */
function randomizedGroupAround(
  path: string,
  index: ResourceScopeIndex,
): string | undefined {
  const byPath = new Map<string, Resource>(
    [...index.resourcePaths].map(([resource, at]) => [at, resource]),
  );
  for (
    let parent = /^(.*)\.body\[\d+\]$/.exec(path)?.[1];
    parent !== undefined;
    parent = /^(.*)\.body\[\d+\]$/.exec(parent)?.[1]
  ) {
    const resource = byPath.get(parent);
    if (
      resource?.kind === "group" &&
      resource.randomize !== undefined &&
      resource.randomize !== false
    )
      return resource.name;
  }
  return undefined;
}
