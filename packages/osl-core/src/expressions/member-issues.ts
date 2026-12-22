/**
 * Check known closed structural objects, and text, numbers and true or false,
 * which have no fields; unknown and open data remain deferred.
 */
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
  /** What the value is, when every value it may hold has no fields at all. */
  plain?: string;
};

const PLAIN: Readonly<Record<string, string>> = {
  string: "text",
  number: "a number",
  integer: "a number",
  boolean: "true or false",
};

/** Text, a number or true or false in words; undefined when it may be anything else. */
function plainValue(type: ValueType): string | undefined {
  const options = (
    typeof type === "object" && type.type === "union" ? type.options : [type]
  ).filter((option) => option !== "null");
  const names = options.map((option) =>
    typeof option === "string" ? PLAIN[option] : undefined,
  );
  if (names.length === 0 || names.includes(undefined)) return undefined;
  return [...new Set(names)].join(", or ");
}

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
    if (typeof type !== "object")
      // `[*]` is read as a member, and a list function reports it on text.
      // The length of text is a number.
      return (
        Object.hasOwn(PLAIN, type) &&
        key !== "__splat__" &&
        !(type === "string" && key === "length")
      );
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
          const plain = plainValue(read);
          issues.set(JSON.stringify([key, tables, plain]), {
            member: key,
            tables,
            ...(plain === undefined ? {} : { plain }),
          });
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
