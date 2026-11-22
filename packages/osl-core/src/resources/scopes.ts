/** One lexical resource-scope model for verification and editor services. */
import type { Program, Resource } from "./index.ts";
export type ResourceScope = {
  declared: ReadonlyMap<string, Resource["kind"]>;
  /**
   * The loops whose body this scope is inside, by name, innermost last: each
   * with its `over` and the scope `over` is read in. Inside a loop's body,
   * `<loop>.item` and `<loop>.index` mean the current pass.
   */
  loops: ReadonlyMap<string, { source: string; scope: ResourceScope }>;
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
    loops: ResourceScope["loops"],
  ) => {
    rs.forEach((r, i) => {
      const path = `${parent}[${i}]`;
      if ("name" in r) declared.set(r.name, r.kind);
      const scope = {
        declared: new Map(declared),
        loops: new Map(loops),
      };
      byPath.set(path, scope);
      if (r.kind === "page" || r.kind === "group")
        walk(r.body, `${path}.body`, declared, loops);
      if (r.kind === "forEach")
        walk(
          r.body,
          `${path}.body`,
          new Map(declared),
          new Map([...loops, [r.name, { source: r.over, scope }]]),
        );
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
