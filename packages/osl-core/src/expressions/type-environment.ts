import { getResourceKind, type Resource } from "../resources/index.ts";
import {
  resolveScopedName,
  type ResourceScope,
  type ResourceScopeIndex,
} from "../resources/scopes.ts";
import { STANDARD_FUNCTIONS } from "./functions.ts";
import { SESSION_ROOT, SESSION_VALUE_TYPE } from "./globals.ts";
import {
  arrayType,
  elementType,
  memberType,
  inferExpressionType,
  type TypeEnvironment,
  type ValueType,
} from "./value-types.ts";

export function resourceTypeEnvironment(
  index: ResourceScopeIndex,
  scope: ResourceScope,
  active = new Set<string>(),
): TypeEnvironment {
  const output = (resource: Resource, member: string): ValueType => {
    const key = `${resource.name}.${member}`;
    if (active.has(key)) return "any";
    const next = new Set(active).add(key);
    const ownScope =
      index.byPath.get(index.resourcePaths.get(resource) ?? "") ?? scope;
    const ownEnv = resourceTypeEnvironment(index, ownScope, next);
    const spec = getResourceKind(resource.kind);
    if (
      !spec?.members &&
      ((member === "answered" && spec?.exposes.answered) ||
        (member === "presented" && spec?.exposes.presented))
    )
      return "boolean";
    if (resource.kind === "forEach") {
      const find = (body: Resource[]): Resource | undefined =>
        body.find((r) => "name" in r && r.name === member) ??
        body
          .flatMap((r) =>
            r.kind === "group" || r.kind === "page" ? [find(r.body)] : [],
          )
          .find(Boolean);
      const child = find(resource.body);
      if (child)
        return arrayType({
          type: "object",
          fields: {
            value: output(child, "value"),
            answered: output(child, "answered"),
            presented: output(child, "presented"),
          },
          open: true,
        });
    }
    return (
      spec?.outputType?.(resource, member, {
        resource: (name) => index.resources.get(name),
        expression: (source) => inferExpressionType(source, ownEnv),
      }) ?? "any"
    );
  };
  const env: TypeEnvironment = {
    resolve(name, member) {
      const iterator = scope.iterators.get(name);
      if (iterator) {
        const item = elementType(
          inferExpressionType(
            iterator.source,
            resourceTypeEnvironment(index, iterator.scope, active),
          ),
        );
        return member === undefined ? item : memberType(item, member);
      }
      if (name === "loopIndex" && scope.declared.has(name)) return "integer";
      if (name === SESSION_ROOT)
        return member === undefined
          ? SESSION_VALUE_TYPE
          : memberType(SESSION_VALUE_TYPE, member);
      const resolved = resolveScopedName(scope, name);
      const resource = resolved ? index.resources.get(resolved) : undefined;
      return resource ? output(resource, member ?? "value") : "any";
    },
    call(name, args) {
      const fn = STANDARD_FUNCTIONS.find((fn) => fn.name === name);
      return typeof fn?.resultType === "function"
        ? fn.resultType(args)
        : (fn?.resultType ?? "any");
    },
  };
  return env;
}
