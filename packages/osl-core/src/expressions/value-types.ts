/** Static possibilities, not runtime evaluation. `any` means unresolved. */
import { parseExpression, type Node } from "./parse.ts";

export type ValueType =
  | "string"
  | "number"
  | "integer"
  | "boolean"
  | "null"
  | "any"
  | { type: "array"; items: ValueType }
  | { type: "record"; values: ValueType }
  | {
      type: "object";
      fields: Readonly<Record<string, ValueType>>;
      optional?: readonly string[];
      open?: boolean;
      /**
       * Set when the object is an element read whole, such as a body element
       * of a loop pass: its kind. Its answer is read through `.value`.
       */
      element?: string;
      /**
       * Set when the object is a table read whole whose columns are
       * declared: the type of one of its rows, which `rows`, `lookupRow`
       * and `lookupRows` give.
       */
      row?: ValueType;
      /** Set when the object is a row of a table that declares its columns: the table's name. */
      rowOf?: string;
    }
  | { type: "union"; options: readonly ValueType[] };

export const arrayType = (items: ValueType): ValueType => ({
  type: "array",
  items,
});
export function unionType(...types: ValueType[]): ValueType {
  const flat = types.flatMap((t) =>
    typeof t === "object" && t.type === "union" ? t.options : [t],
  );
  if (flat.includes("any")) return "any";
  const unique = [...new Map(flat.map((t) => [JSON.stringify(t), t])).values()];
  return unique.length === 1
    ? unique[0]!
    : unique.length
      ? { type: "union", options: unique }
      : "any";
}
export const unanswered = (type: ValueType): ValueType =>
  unionType(type, "null");
export function valueTypeOf(value: unknown): ValueType {
  if (value === null) return "null";
  if (typeof value === "number")
    return Number.isInteger(value) ? "integer" : "number";
  if (typeof value === "string" || typeof value === "boolean")
    return typeof value === "string" ? "string" : "boolean";
  if (Array.isArray(value))
    return arrayType(unionType(...value.map(valueTypeOf)));
  if (value && typeof value === "object")
    return {
      type: "object",
      fields: Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, valueTypeOf(item)]),
      ),
    };
  return "any";
}
export function memberType(type: ValueType, member: string): ValueType {
  if (typeof type === "object") {
    if (type.type === "union")
      return unionType(
        ...type.options
          .filter((t) => t !== "null")
          .map((t) => memberType(t, member)),
      );
    if (type.type === "object") return type.fields[member] ?? "any";
    if (type.type === "record") return type.values;
    if (type.type === "array" && member === "length") return "integer";
  }
  if (type === "string" && member === "length") return "integer";
  return "any";
}
export function elementType(type: ValueType): ValueType {
  if (typeof type === "object" && type.type === "array") return type.items;
  if (typeof type === "object" && type.type === "record") return type.values;
  if (typeof type === "object" && type.type === "union")
    return unionType(
      ...type.options.filter((t) => t !== "null").map(elementType),
    );
  return "any";
}
/**
 * The key a `for` binds alongside each item: the index of an item of a list,
 * the key of a record, unknown otherwise. The verifier's type checks bind it
 * so; what an expression gives leaves a record's key unknown, as the value it
 * names may be a number.
 */
export function keyType(type: ValueType): ValueType {
  if (typeof type === "object" && type.type === "array") return "integer";
  if (
    typeof type === "object" &&
    (type.type === "record" || type.type === "object")
  )
    return "string";
  if (typeof type === "object" && type.type === "union")
    return unionType(...type.options.filter((t) => t !== "null").map(keyType));
  return "any";
}
/** Unknown data is deferred; known incompatible members of a union are rejected.
 * Unanswered null on an otherwise compatible binding is deferred to runtime.
 * A literal null remains incompatible with a non-null receiving contract. */
export function valueTypeAssignable(
  actual: ValueType,
  expected: ValueType,
): boolean {
  if (actual === "any" || expected === "any") return true;
  // An element read whole is reported as such; its members are not compared.
  if (typeof actual === "object" && actual.type === "object" && actual.element)
    return true;
  if (typeof actual === "object" && actual.type === "union") {
    const values = actual.options.filter((t) => t !== "null");
    return (values.length ? values : actual.options).every((t) =>
      valueTypeAssignable(t, expected),
    );
  }
  if (typeof expected === "object" && expected.type === "union")
    return expected.options.some((t) => valueTypeAssignable(actual, t));
  if (typeof actual === "string" || typeof expected === "string")
    return (
      actual === expected || (actual === "integer" && expected === "number")
    );
  if (actual.type === "record" && expected.type === "record")
    return valueTypeAssignable(actual.values, expected.values);
  if (actual.type === "array" && expected.type === "array")
    return valueTypeAssignable(actual.items, expected.items);
  if (actual.type === "object" && expected.type === "record")
    return Object.values(actual.fields).every((type) =>
      valueTypeAssignable(type, expected.values),
    );
  if (actual.type === "object" && expected.type === "object")
    return Object.entries(expected.fields).every(([name, type]) =>
      name in actual.fields
        ? (!actual.optional?.includes(name) ||
            expected.optional?.includes(name) === true) &&
          valueTypeAssignable(actual.fields[name]!, type)
        : actual.open === true || expected.optional?.includes(name) === true,
    );
  return false;
}
export function formatValueType(type: ValueType): string {
  if (typeof type === "string") return type === "any" ? "unknown" : type;
  if (type.type === "array") return `Array<${formatValueType(type.items)}>`;
  if (type.type === "record")
    return `Record<string, ${formatValueType(type.values)}>`;
  if (type.type === "union")
    return type.options.map(formatValueType).join(" | ");
  return `{ ${Object.entries(type.fields)
    .map(
      ([k, v]) =>
        `${k}${type.optional?.includes(k) ? "?" : ""}: ${formatValueType(v)}`,
    )
    .join(", ")}${type.open ? ", …" : ""} }`;
}
/**
 * How a value reads where true or false belongs (an operand of `&&`, `||`
 * or `!`, the test of a conditional, the `if` of a `for`, a condition
 * field): `boolean` when it is exactly true or false; `nullable` when it is
 * true, false or null, as an unanswered true-or-false output; `other` when
 * its type is known and is something else; `unknown` when nothing is known
 * of it, or it is an element read whole, which another check reports.
 */
export function truthOf(
  type: ValueType,
): "boolean" | "nullable" | "other" | "unknown" {
  if (type === "any") return "unknown";
  if (type === "boolean") return "boolean";
  if (typeof type !== "object") return "other";
  if (type.type === "object" && type.element !== undefined) return "unknown";
  if (type.type !== "union") return "other";
  if (type.options.some((option) => truthOf(option) === "unknown"))
    return "unknown";
  const values = type.options.filter((option) => option !== "null");
  if (values.length === 0 || values.some((option) => option !== "boolean"))
    return "other";
  return values.length === type.options.length ? "boolean" : "nullable";
}
export type TypeEnvironment = {
  resolve(name: string, member?: string): ValueType;
  call(name: string, args: readonly ValueType[]): ValueType;
  locals?: ReadonlyMap<string, ValueType>;
  implicitParameterType?: ValueType;
  /** A sum, difference, product or negation of whole numbers is a whole number. */
  wholeArithmetic?: boolean;
};
export function inferExpressionType(
  source: string,
  env: TypeEnvironment,
): ValueType {
  const parsed = parseExpression(source);
  return parsed.ok ? inferNodeType(parsed.node, env) : "any";
}
/** Whether a value is a whole number whenever it is a number: an integer, possibly null. */
function whole(type: ValueType): boolean {
  if (type === "integer") return true;
  return (
    typeof type === "object" &&
    type.type === "union" &&
    type.options.includes("integer") &&
    type.options.every((option) => option === "integer" || option === "null")
  );
}
export function inferNodeType(node: Node, env: TypeEnvironment): ValueType {
  const infer = (n: Node) => inferNodeType(n, env);
  const takesTrueOrFalse = (n: Node) => {
    const truth = truthOf(infer(n));
    return truth === "boolean" || truth === "unknown";
  };
  const bound = (
    ...locals: ReadonlyArray<readonly [string, ValueType]>
  ): TypeEnvironment => ({
    ...env,
    locals: new Map([...(env.locals ?? []), ...locals]),
  });
  const localEnv = (names: string[], source: ValueType): TypeEnvironment =>
    bound(...names.map((name) => [name, source] as const));
  switch (node.t) {
    case "lit":
      return valueTypeOf(node.v);
    case "ident":
      return env.locals?.get(node.name) ?? env.resolve(node.name);
    case "tpl":
      return "string";
    case "unknown":
      return "any";
    case "arr":
      return arrayType(unionType(...node.items.map(infer)));
    case "obj":
      return {
        type: "object",
        fields: Object.fromEntries(
          node.entries.map(([key, val]) => [key, infer(val)]),
        ),
      };
    case "member": {
      if (
        node.obj.t === "member" &&
        node.obj.prop === "__splat__" &&
        !node.obj.computed
      )
        return arrayType(
          memberType(elementType(infer(node.obj.obj)), node.prop),
        );
      if (
        node.obj.t === "ident" &&
        !env.locals?.has(node.obj.name) &&
        !node.computed
      )
        return env.resolve(node.obj.name, node.prop);
      const base = infer(node.obj);
      return node.computed ? elementType(base) : memberType(base, node.prop);
    }
    case "unary":
      return node.op !== "!"
        ? env.wholeArithmetic && node.op === "-" && whole(infer(node.arg))
          ? "integer"
          : "number"
        : takesTrueOrFalse(node.arg)
          ? "boolean"
          : "any";
    case "bin": {
      if (
        ["==", "!=", "===", "!==", "<", ">", "<=", ">=", "in"].includes(node.op)
      )
        return "boolean";
      const textOrWhole =
        node.op === "+" ||
        (env.wholeArithmetic && ["-", "*"].includes(node.op));
      if (!textOrWhole) return "number";
      // Each operand is inferred once: inferring it again for each question
      // doubled the work at every `+` of a chain.
      const left = infer(node.left);
      const right = infer(node.right);
      if (node.op === "+" && (left === "string" || right === "string"))
        return "string";
      return env.wholeArithmetic && whole(left) && whole(right)
        ? "integer"
        : "number";
    }
    case "log":
      // `&&`, `||` and `!` take true or false and give true or false. An
      // operand of another known type is an error the verifier reports; the
      // whole is then left unknown, so the error is not repeated by the
      // check that reads the whole.
      return node.children.every(takesTrueOrFalse) ? "boolean" : "any";
    case "cond":
      return unionType(infer(node.cons), infer(node.alt));
    case "arrow":
      return inferNodeType(
        node.body,
        localEnv(node.params, env.implicitParameterType ?? "any"),
      );
    case "call": {
      if (node.callee.t === "ident")
        return env.call(node.callee.name, node.args.map(infer));
      if (node.callee.t === "member") {
        const method = node.callee.prop;
        const input = infer(node.callee.obj);
        if (method === "filter" || method === "slice") return input;
        if (method === "includes" || method === "contains") return "boolean";
        const callback = node.args[0];
        if (method === "map" && callback?.t === "arrow")
          return arrayType(
            inferNodeType(
              callback.body,
              localEnv(callback.params, elementType(input)),
            ),
          );
        const known = infer(node.callee);
        if (known !== "any") return known;
      }
      return "any";
    }
    case "listFor": {
      const source = infer(node.source);
      const key = keyType(source) === "integer" ? "integer" : "any";
      return arrayType(
        inferNodeType(
          node.body,
          bound(
            [node.valueVar, elementType(source)],
            ...(node.keyVar ? [[node.keyVar, key] as const] : []),
          ),
        ),
      );
    }
    case "objectFor":
      return { type: "object", fields: {}, open: true };
  }
}
