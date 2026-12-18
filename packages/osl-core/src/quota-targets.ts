import type { Program, QuotaCell, QuotaResource } from "./resources/index.ts";
import {
  buildResourceScopes,
  type ResourceScopeIndex,
  type ResourceScope,
} from "./resources/scopes.ts";

// Millionths of a percentage point. Integer arithmetic keeps decimal ties
// exact even when the product exceeds Number.MAX_SAFE_INTEGER.
function share(percent: number, base: number): number {
  const units = BigInt(percent.toFixed(6).replace(".", ""));
  return Number((units * BigInt(base) + 50_000_000n) / 100_000_000n);
}

/** Planned limits can look forward, including within the same loop.
 * A loop's cells remain private to that loop and its descendants. */
export function quotaLimitVisible(
  index: ResourceScopeIndex,
  scope: ResourceScope,
  name: string,
): boolean {
  const resource = index.resources.get(name);
  if (resource?.kind !== "quota") return false;
  const base = index.byPath.get(index.resourcePaths.get(resource)!)!;
  return [...base.loops.keys()].every((loop) => scope.loops.has(loop));
}

/** Resolve the whole dependency graph once, including forward references. */
export function quotaTargets(scopes: ResourceScopeIndex) {
  const limits = new Map<QuotaCell, number>();
  const problems = new Map<QuotaCell, string>();
  const bases = new Map<QuotaCell, QuotaCell>();
  const names = new Set<string>();
  const ambiguous = new Set<string>();
  const cells = new Map<string, QuotaCell | null>();
  for (const resource of scopes.resourcePaths.keys()) {
    if (!("name" in resource)) continue;
    if (names.has(resource.name)) ambiguous.add(resource.name);
    names.add(resource.name);
    if (resource.kind !== "quota") continue;
    for (const cell of resource.cells) {
      const key = `${resource.name}.${cell.name}.limit`;
      cells.set(key, cells.has(key) ? null : cell);
    }
  }
  for (const [resource, path] of scopes.resourcePaths) {
    if (resource.kind !== "quota") continue;
    const scope = scopes.byPath.get(path)!;
    for (const cell of resource.cells) {
      const { limit } = cell;
      if (typeof limit === "number") {
        limits.set(cell, limit);
        continue;
      }
      const name = limit.of.split(".")[0]!;
      const base = cells.get(limit.of);
      if (ambiguous.has(name) || base === null)
        problems.set(cell, `Ambiguous quota limit "${limit.of}".`);
      else if (!base || !quotaLimitVisible(scopes, scope, name))
        problems.set(
          cell,
          `Expected a visible quota cell limit, found "${limit.of}".`,
        );
      else bases.set(cell, base);
    }
  }

  // Each cell has at most one dependency. Walk iteratively so a long chain
  // cannot exhaust the call stack. Cache both successes and failures.
  for (const start of bases.keys()) {
    if (limits.has(start) || problems.has(start)) continue;
    const chain = new Set<QuotaCell>();
    let current = start;
    while (
      bases.has(current) &&
      !limits.has(current) &&
      !problems.has(current)
    ) {
      if (chain.has(current)) {
        let member = current;
        do {
          problems.set(member, "Circular quota limit reference.");
          member = bases.get(member)!;
        } while (member !== current);
        break;
      }
      chain.add(current);
      current = bases.get(current)!;
    }
    for (const cell of [...chain].reverse()) {
      if (problems.has(cell) || typeof cell.limit === "number") continue;
      const base = limits.get(bases.get(cell)!);
      if (base === undefined)
        problems.set(cell, `Cannot resolve quota limit "${cell.limit.of}".`);
      else limits.set(cell, share(cell.limit.percent, base));
    }
  }
  return { limits, problems };
}

export type ResolvedQuota = Omit<QuotaResource, "cells"> & {
  cells: (Omit<QuotaCell, "limit"> & { limit: number })[];
};

/** Resolve one quota from a schema-checked program without mutating its source. */
export function resolveQuota(
  program: Program,
  quota: QuotaResource,
): ResolvedQuota {
  const { limits, problems } = quotaTargets(buildResourceScopes(program));
  const cells = quota.cells.map((cell) => {
    const limit = limits.get(cell);
    if (limit === undefined)
      throw new Error(
        problems.get(cell) ?? "Expected a quota from this program.",
      );
    return { ...cell, limit };
  });
  return { ...quota, cells };
}
