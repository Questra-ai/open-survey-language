import { collectExpressionDependencies } from "./expressions.ts";
import { hasName, type Program, type Resource } from "./types.ts";

const MOVABLE_HIDDEN_KINDS = new Set<Resource["kind"]>([
  "compute",
  "quota",
  "sample",
  "cross",
]);

const EXPRESSION_FIELD_NAMES = new Set([
  "balanceOn",
  "default",
  "expression",
  "filter",
  "over",
  "showIf",
  "when",
]);

/**
 * Move hidden dependency-bearing resources to the earliest safe position.
 *
 * Respondent-visible resources keep their relative order. Only support
 * resources such as computes, quotas, samples, and crosses may move. Each
 * movable resource is placed after the resources it references and before the
 * first fixed resource that references it when that interval is possible.
 */
export function orderHiddenResourcesAfterDependencies(
  program: Program,
): Program {
  if (program.length < 2) return program;

  const normalized = program.map((resource): Resource => {
    if (resource.kind !== "forEach" && resource.kind !== "group") {
      return resource;
    }
    const body = orderHiddenResourcesAfterDependencies(resource.body);
    return body === resource.body ? resource : { ...resource, body };
  });

  const ordered = orderResourceList(normalized);
  return arraysEqual(program, ordered) ? program : ordered;
}

function orderResourceList(resources: Resource[]): Resource[] {
  const movable = resources.filter(isMovableHiddenResource);
  if (movable.length === 0) return resources;

  const nameToResource = new Map<string, Resource>();
  for (const resource of resources) {
    if (hasName(resource) && !nameToResource.has(resource.name)) {
      nameToResource.set(resource.name, resource);
    }
  }

  const refsByResource = new Map<Resource, Set<string>>();
  for (const resource of resources) {
    refsByResource.set(
      resource,
      collectKnownExpressionReferences(resource, nameToResource),
    );
  }

  const movableSet = new Set(movable);
  const movableOrder = topologicalMovableOrder(
    movable,
    movableSet,
    nameToResource,
    refsByResource,
  );
  if (movableOrder.length !== movable.length) return resources;

  const fixed = resources.filter((resource) => !movableSet.has(resource));
  const fixedConsumersByHidden = buildFixedConsumersByHidden(
    fixed,
    movable,
    refsByResource,
  );
  const metadataFloor = countLeadingMetadata(fixed);
  const result = [...fixed];
  let previousMovable: Resource | undefined;

  for (const resource of movableOrder) {
    const positions = indexResources(result);
    let insertAt = metadataFloor;

    const firstFixedConsumer = fixedConsumersByHidden.get(resource)?.[0];
    const firstFixedConsumerIndex = firstFixedConsumer
      ? positions.get(firstFixedConsumer)
      : undefined;

    if (previousMovable) {
      const previousIndex = positions.get(previousMovable);
      if (
        previousIndex !== undefined &&
        (firstFixedConsumerIndex === undefined ||
          previousIndex < firstFixedConsumerIndex)
      ) {
        insertAt = Math.max(insertAt, previousIndex + 1);
      }
    }

    for (const ref of refsByResource.get(resource) ?? []) {
      const dependency = nameToResource.get(ref);
      if (!dependency || dependency === resource) continue;
      const dependencyIndex = positions.get(dependency);
      if (dependencyIndex !== undefined) {
        insertAt = Math.max(insertAt, dependencyIndex + 1);
      }
    }

    if (
      firstFixedConsumerIndex !== undefined &&
      insertAt <= firstFixedConsumerIndex
    ) {
      insertAt = Math.min(insertAt, firstFixedConsumerIndex);
    }

    result.splice(Math.min(insertAt, result.length), 0, resource);
    previousMovable = resource;
  }

  return result;
}

function topologicalMovableOrder(
  movable: Resource[],
  movableSet: ReadonlySet<Resource>,
  nameToResource: ReadonlyMap<string, Resource>,
  refsByResource: ReadonlyMap<Resource, ReadonlySet<string>>,
): Resource[] {
  const outgoing = new Map<Resource, Set<Resource>>();
  const indegree = new Map<Resource, number>();
  for (const resource of movable) {
    outgoing.set(resource, new Set());
    indegree.set(resource, 0);
  }

  for (const resource of movable) {
    for (const ref of refsByResource.get(resource) ?? []) {
      const dependency = nameToResource.get(ref);
      if (
        !dependency ||
        dependency === resource ||
        !movableSet.has(dependency)
      ) {
        continue;
      }
      const edges = outgoing.get(dependency);
      if (!edges || edges.has(resource)) continue;
      edges.add(resource);
      indegree.set(resource, (indegree.get(resource) ?? 0) + 1);
    }
  }

  const originalIndex = new Map(
    movable.map((resource, index) => [resource, index]),
  );
  const ready = movable
    .filter((resource) => (indegree.get(resource) ?? 0) === 0)
    .sort((a, b) => originalIndex.get(a)! - originalIndex.get(b)!);
  const ordered: Resource[] = [];

  while (ready.length > 0) {
    const resource = ready.shift()!;
    ordered.push(resource);
    for (const next of outgoing.get(resource) ?? []) {
      const nextDegree = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, nextDegree);
      if (nextDegree === 0) insertReady(ready, next, originalIndex);
    }
  }

  return ordered;
}

function buildFixedConsumersByHidden(
  fixed: Resource[],
  movable: Resource[],
  refsByResource: ReadonlyMap<Resource, ReadonlySet<string>>,
): Map<Resource, Resource[]> {
  const byName = new Map<string, Resource>();
  for (const resource of movable) {
    if (hasName(resource)) byName.set(resource.name, resource);
  }

  const consumers = new Map<Resource, Resource[]>();
  for (const resource of fixed) {
    for (const ref of refsByResource.get(resource) ?? []) {
      const hidden = byName.get(ref);
      if (!hidden) continue;
      const list = consumers.get(hidden);
      if (list) list.push(resource);
      else consumers.set(hidden, [resource]);
    }
  }
  return consumers;
}

function insertReady(
  ready: Resource[],
  resource: Resource,
  originalIndex: ReadonlyMap<Resource, number>,
): void {
  const index = originalIndex.get(resource) ?? Number.MAX_SAFE_INTEGER;
  const insertAt = ready.findIndex(
    (candidate) =>
      (originalIndex.get(candidate) ?? Number.MAX_SAFE_INTEGER) > index,
  );
  if (insertAt === -1) ready.push(resource);
  else ready.splice(insertAt, 0, resource);
}

function isMovableHiddenResource(resource: Resource): boolean {
  return MOVABLE_HIDDEN_KINDS.has(resource.kind);
}

function collectKnownExpressionReferences(
  resource: Resource,
  nameToResource: ReadonlyMap<string, Resource>,
): Set<string> {
  const refs = new Set<string>();
  const knownNames = new Set(nameToResource.keys());
  collectExpressionStrings(resource, (expression) => {
    for (const name of collectExpressionDependencies(expression, knownNames)) {
      refs.add(name);
    }
  });
  return refs;
}

function collectExpressionStrings(
  value: unknown,
  onExpression: (expression: string) => void,
  key?: string,
): void {
  if (typeof value === "string") {
    if (key && EXPRESSION_FIELD_NAMES.has(key)) onExpression(value);
    return;
  }
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) collectExpressionStrings(item, onExpression, key);
    return;
  }
  for (const [childKey, childValue] of Object.entries(value)) {
    collectExpressionStrings(childValue, onExpression, childKey);
  }
}

function indexResources(
  resources: ReadonlyArray<Resource>,
): Map<Resource, number> {
  return new Map(resources.map((resource, index) => [resource, index]));
}

function countLeadingMetadata(resources: ReadonlyArray<Resource>): number {
  let count = 0;
  for (const resource of resources) {
    if (resource.kind !== "metadata") break;
    count++;
  }
  return count;
}

function arraysEqual(
  a: ReadonlyArray<Resource>,
  b: ReadonlyArray<Resource>,
): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}
