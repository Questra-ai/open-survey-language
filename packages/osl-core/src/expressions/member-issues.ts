/** Check known closed structural objects; unknown and open data remain deferred. */
import { parseExpression, type Node } from "./parse.ts";
import { withTextSlots } from "./text-slots.ts";
import {
  elementType,
  inferNodeType,
  type TypeEnvironment,
  type ValueType,
} from "./value-types.ts";

export type MemberIssue = {
  /** The member read, which the value does not have. */
  member: string;
  /** The tables the value is a row of, when it is a row; empty otherwise. */
  tables: string[];
};

/** The tables whose rows a value may be. */
function rowTables(type: ValueType): string[] {
  if (typeof type !== "object") return [];
  if (type.type === "union") return type.options.flatMap(rowTables);
  return type.type === "object" && type.rowOf !== undefined ? [type.rowOf] : [];
}

export function expressionMemberIssues(
  source: string,
  env: TypeEnvironment,
): MemberIssue[] {
  const parsed = parseExpression(source, { preserveComputedKeys: true });
  if (!parsed.ok) return [];
  const issues = new Map<string, MemberIssue>();
  const missing = (type: ValueType, key: string): boolean => {
    if (typeof type !== "object") return false;
    if (type.type === "union") {
      const options = type.options.filter((type) => type !== "null");
      return options.length > 0 && options.every((type) => missing(type, key));
    }
    return (
      type.type === "object" && !type.open && !Object.hasOwn(type.fields, key)
    );
  };
  const walk = (node: Node, scope: TypeEnvironment): void => {
    const local = (names: string[], type: ValueType): TypeEnvironment => ({
      ...scope,
      locals: new Map([
        ...(scope.locals ?? []),
        ...names.map((name) => [name, type] as const),
      ]),
    });
    if (node.t === "member") {
      walk(node.obj, scope);
      if (node.computedKey) walk(node.computedKey, scope);
      const key = !node.computed
        ? node.prop
        : node.computedKey?.t === "lit" &&
            typeof node.computedKey.v === "string"
          ? node.computedKey.v
          : undefined;
      // Root resource namespaces are checked by resource membership rules.
      if (
        key !== undefined &&
        (node.obj.t !== "ident" || scope.locals?.has(node.obj.name))
      ) {
        const read =
          node.obj.t === "member" &&
          node.obj.prop === "__splat__" &&
          !node.obj.computed
            ? elementType(inferNodeType(node.obj.obj, scope))
            : inferNodeType(node.obj, scope);
        if (missing(read, key)) {
          const tables = [...new Set(rowTables(read))];
          issues.set(JSON.stringify([key, tables]), { member: key, tables });
        }
      }
      return;
    }
    if (node.t === "listFor" || node.t === "objectFor") {
      walk(node.source, scope);
      const child = local(
        [node.valueVar, ...(node.keyVar ? [node.keyVar] : [])],
        elementType(inferNodeType(node.source, scope)),
      );
      if (node.t === "listFor") walk(node.body, child);
      else {
        walk(node.keyExpr, child);
        walk(node.valueExpr, child);
      }
      if (node.filter) walk(node.filter, child);
      return;
    }
    if (node.t === "arrow") {
      walk(node.body, local(node.params, scope.implicitParameterType ?? "any"));
      return;
    }
    if (
      node.t === "call" &&
      node.callee.t === "member" &&
      ["map", "filter", "some", "every", "find"].includes(node.callee.prop)
    ) {
      walk(node.callee, scope);
      for (const arg of node.args)
        walk(arg, {
          ...scope,
          implicitParameterType: elementType(
            inferNodeType(node.callee.obj, scope),
          ),
        });
      return;
    }
    // Remaining AST nodes contain no new lexical scope.
    const children = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(children);
      else if (value && typeof value === "object" && "t" in value)
        walk(value as Node, scope);
    };
    Object.values(node).forEach(children);
  };
  walk(withTextSlots(parsed.node), env);
  return [...issues.values()];
}
