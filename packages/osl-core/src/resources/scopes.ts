/** One lexical resource-scope model for verification and editor services. */
import type { Program, Resource } from "./index.ts";
export type ResourceScope = {
  declared: ReadonlyMap<string, Resource["kind"]>;
  iterators: ReadonlyMap<string, { source: string; scope: ResourceScope }>;
};
export type ResourceScopeIndex = {
  resources: ReadonlyMap<string, Resource>;
  byPath: ReadonlyMap<string, ResourceScope>;
  resourcePaths: ReadonlyMap<Resource, string>;
};
export function buildResourceScopes(program: Program): ResourceScopeIndex {
  const resources = new Map<string, Resource>();
  const globals = new Map<string, Resource["kind"]>();
  const resourcePaths = new Map<Resource, string>();
  const index = (rs: Resource[], path: string, inLoop: boolean) =>
    rs.forEach((r, i) => {
      const p = `${path}[${i}]`;
      resourcePaths.set(r, p);
      if ("name" in r) {
        resources.set(r.name, r);
        if (!inLoop) globals.set(r.name, r.kind);
      }
      if (r.kind === "page" || r.kind === "group" || r.kind === "forEach")
        index(r.body, `${p}.body`, inLoop || r.kind === "forEach");
    });
  index(program, "program", false);
  const byPath = new Map<string, ResourceScope>();
  const walk = (
    rs: Resource[],
    parent: string,
    declared: Map<string, Resource["kind"]>,
    iterators: ResourceScope["iterators"],
  ) => {
    rs.forEach((r, i) => {
      const path = `${parent}[${i}]`;
      if ("name" in r) declared.set(r.name, r.kind);
      const scope = {
        declared: new Map(declared),
        iterators: new Map(iterators),
      };
      byPath.set(path, scope);
      if (r.kind === "page" || r.kind === "group")
        walk(r.body, `${path}.body`, declared, iterators);
      if (r.kind === "forEach") {
        const child = new Map(declared);
        child.set(r.as, "forEach");
        child.set("loopIndex", "forEach");
        child.set("loop", "forEach");
        walk(
          r.body,
          `${path}.body`,
          child,
          new Map([...iterators, [r.as, { source: r.over, scope }]]),
        );
      }
    });
  };
  walk(program, "program", new Map(globals), new Map());
  return { resources, byPath, resourcePaths };
}
export function resolveScopedName(
  scope: Pick<ResourceScope, "declared">,
  name: string,
): string | undefined {
  if (scope.declared.has(name)) return name;
  if (!/^[A-Za-z]+\d+[A-Za-z]?$/.test(name)) return undefined;
  return [...scope.declared.keys()].find(
    (candidate) => candidate.toLowerCase() === name.toLowerCase(),
  );
}
