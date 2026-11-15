/** Static declared relationships only; does not schedule or execute respondents. */
import {
  RESOURCE_KINDS,
  getResourceKind,
  type Program,
  type Resource,
  type Finding,
} from "./index.ts";
import { visitDynamicFields } from "../shared/dynamic-fields.ts";
export type ResourceRelationship = {
  from: string;
  to: string;
  path: string;
  relation: "membership" | "order";
  targetKind: string;
};
export function resourceReferenceGraph(program: Program) {
  const nodes: { id: string; resource: Resource }[] = [];
  const walk = (resources: Resource[], prefix: string) =>
    resources.forEach((resource, i) => {
      const id = `${prefix}[${i}]`;
      nodes.push({ id, resource });
      if (resource.kind === "group" || resource.kind === "forEach")
        walk(resource.body, `${id}.body`);
    });
  walk(program, "program");
  const findings: Finding[] = [];
  const edges: ResourceRelationship[] = [];
  const boundaries = new Set(RESOURCE_KINDS.map((kind) => kind.schema));
  const emit = (path: string, reason: string) =>
    findings.push({ path, reason, level: "low" });
  for (const node of nodes) {
    if (node.resource.kind === "page" && !/^program\[\d+\]$/.test(node.id))
      emit(
        node.id,
        "page declarations must be top-level; nested resources may reference a global page",
      );
    const spec = getResourceKind(node.resource.kind);
    if (!spec) continue;
    visitDynamicFields(
      spec.schema,
      node.resource,
      (site, value) => {
        if (site.contract.kind !== "reference") return;
        const path = `${node.id}.${site.path}`;
        const ref = value as
          { kind?: string; name?: string; targetKind?: string } | undefined;
        if (
          ref?.kind !== "resourceReference" ||
          ref.targetKind !== site.contract.targetKind ||
          typeof ref.name !== "string"
        ) {
          emit(path, `expected a typed ${site.contract.targetKind} reference`);
          return;
        }
        const candidates = nodes.filter(
          (other) =>
            /^program\[\d+\]$/.test(other.id) &&
            "name" in other.resource &&
            other.resource.name === ref.name,
        );
        if (!candidates.length) {
          emit(path, `reference target "${ref.name}" is not declared`);
          return;
        }
        if (candidates.length !== 1) {
          emit(
            path,
            `reference target "${ref.name}" is ambiguous (${candidates.length} declarations)`,
          );
          return;
        }
        const target = candidates[0]!;
        if (target.resource.kind !== ref.targetKind) {
          emit(
            path,
            `reference "${ref.name}" requires ${ref.targetKind}, found ${target.resource.kind}`,
          );
          return;
        }
        if (!/^program\[\d+\]$/.test(target.id)) {
          emit(
            path,
            `reference "${ref.name}" must target a top-level ${ref.targetKind}`,
          );
          return;
        }
        edges.push({
          from: node.id,
          to: target.id,
          path,
          relation: site.contract.relation,
          targetKind: ref.targetKind,
        });
      },
      boundaries,
    );
  }
  const pageNames = new Set<string>();
  for (const node of nodes.filter((node) => node.resource.kind === "page")) {
    const name = (node.resource as { name: string }).name;
    if (pageNames.has(name))
      emit(node.id, `duplicate page declaration "${name}"`);
    pageNames.add(name);
  }
  const orderEdges = edges.filter((edge) => edge.relation === "order");
  // Report each cyclic ordering edge; membership is not execution order.
  const reaches = (
    from: string,
    to: string,
    seen = new Set<string>(),
  ): boolean => {
    if (from === to) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return orderEdges.some(
      (edge) => edge.from === from && reaches(edge.to, to, seen),
    );
  };
  for (const edge of orderEdges)
    if (reaches(edge.to, edge.from))
      emit(
        edge.path,
        "page ordering cycle: after relationships must be acyclic",
      );
  const pages = nodes.filter((node) => node.resource.kind === "page");
  const remaining = new Set(pages.map((node) => node.id));
  const pageOrder: string[] = [];
  while (remaining.size) {
    const ready = pages.find(
      (node) =>
        remaining.has(node.id) &&
        !orderEdges.some(
          (edge) => edge.from === node.id && remaining.has(edge.to),
        ),
    );
    if (!ready) break;
    remaining.delete(ready.id);
    pageOrder.push(ready.id);
  }
  return {
    nodes,
    edges,
    findings,
    pageOrder: findings.length ? undefined : pageOrder,
  };
}
