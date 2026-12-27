/**
 * Comparisons with a value of the right type that is never held, so that the
 * comparison gives everyone the same answer:
 *
 * - `session.device.type` with text other than the kinds of device it can be
 *   (`SessionMemberSpec.values`), such as `"smartphone"`;
 * - the `.value` of a `conjoint` that offers a none option with `0`. The none
 *   option is stored as null, so it is tested with `.none`.
 *
 * `==`, `!=` and `contains` are read. A value is followed back through a var,
 * a `for` item and an index that only copy it; one that is worked out, such as
 * `task.none ? 0 : task.value`, is not. The findings are warnings: a design
 * may number a profile 0.
 */
import { SESSION_MEMBER_SPECS, SESSION_ROOT } from "../expressions/globals.ts";
import type { Node } from "../expressions/index.ts";
import { renderExpression } from "../expressions/render.ts";
import {
  elementType,
  inferNodeType,
  keyType,
  type TypeEnvironment,
  type ValueType,
} from "../expressions/value-types.ts";
import type { Finding } from "../resources/registry.ts";

/** Words for a kind of device that `session.device.type` has another word for. */
const DEVICE_WORDS: ReadonlyMap<string, string> = new Map([
  ["phone", "mobile"],
  ["smartphone", "mobile"],
  ["laptop", "desktop"],
]);

/** Where a value comes from unchanged. */
type Origin =
  | { from: "session"; field: string; values: readonly string[] }
  | { from: "conjoint"; read: Extract<Node, { t: "member" }> };

/** What an expression's names mean where a node is written. */
type Place = {
  env: TypeEnvironment;
  /** What each name bound by a `for` or an arrow function holds, where known. */
  origins: ReadonlyMap<string, Origin | undefined>;
  /** The vars followed to get here, so that one that reads itself ends. */
  followed: readonly string[];
};

type Literal = string | number | boolean | null;

/** The names of a dotted read: `session.device.type` gives all three. */
function dotted(node: Node): string[] | undefined {
  if (node.t === "ident") return [node.name];
  if (node.t !== "member" || node.computed) return undefined;
  const before = dotted(node.obj);
  return before && [...before, node.prop];
}

const literal = (node: Node): Literal | undefined =>
  node.t === "lit" ? (node.v as Literal) : undefined;

export function checkValuesNeverHeld(
  root: Node,
  path: string,
  env: TypeEnvironment,
  /** The expression of the var a name means, undefined for any other name. */
  variable: (name: string) => Node | undefined,
  findings: Finding[],
  /** Names bound by the expression's surroundings, of unknown type. */
  locals: ReadonlySet<string> = new Set(),
): void {
  const report = (reason: string) => {
    if (!findings.some((f) => f.path === path && f.reason === reason))
      findings.push({ path, level: "medium", reason });
  };

  /** The expression a node reads whole as `x.value`, where `x` is a var, and what its names mean. */
  const followed = (node: Node, at: Place): [Node, Place] | undefined => {
    const names = dotted(node);
    if (names?.length !== 2 || names[1] !== "value") return undefined;
    const name = names[0]!;
    if (at.origins.has(name) || at.followed.includes(name)) return undefined;
    const expression = variable(name);
    return (
      expression && [
        expression,
        { env, origins: new Map(), followed: [...at.followed, name] },
      ]
    );
  };
  const origin = (node: Node, at: Place): Origin | undefined => {
    if (node.t === "ident") return at.origins.get(node.name);
    if (node.t !== "member") return undefined;
    if (node.computed) return itemOrigin(node.obj, at);
    const names = dotted(node);
    if (names?.[0] === SESSION_ROOT && !at.origins.has(SESSION_ROOT)) {
      const field = names.slice(1).join(".");
      const values = SESSION_MEMBER_SPECS.find(
        (spec) => spec.name === field,
      )?.values;
      return values && { from: "session", field, values };
    }
    if (node.prop !== "value") return undefined;
    const read = inferNodeType(node.obj, at.env);
    // A conjoint has `.none` only where it offers a none option.
    if (
      typeof read === "object" &&
      read.type === "object" &&
      read.element === "conjoint" &&
      Object.hasOwn(read.fields, "none")
    )
      return { from: "conjoint", read: node };
    const held = followed(node, at);
    return held && origin(...held);
  };
  /** Where every item of a list comes from. */
  const itemOrigin = (node: Node, at: Place): Origin | undefined => {
    if (node.t === "listFor") return origin(node.body, inFor(node, at));
    const held = followed(node, at);
    return held && itemOrigin(...held);
  };
  /** The body of a `for`, with its item and key bound. */
  const inFor = (
    node: Extract<Node, { t: "listFor" | "objectFor" }>,
    at: Place,
  ): Place => {
    const source = inferNodeType(node.source, at.env);
    return bind(at, [
      [node.valueVar, elementType(source), itemOrigin(node.source, at)],
      ...(node.keyVar === null
        ? []
        : [[node.keyVar, keyType(source), undefined] as const]),
    ]);
  };
  const bind = (
    at: Place,
    names: ReadonlyArray<readonly [string, ValueType, Origin | undefined]>,
  ): Place => ({
    ...at,
    env: {
      ...at.env,
      locals: new Map([
        ...(at.env.locals ?? []),
        ...names.map(([name, type]) => [name, type] as const),
      ]),
    },
    origins: new Map([
      ...at.origins,
      ...names.map(([name, , from]) => [name, from] as const),
    ]),
  });

  const check = (
    held: Origin | undefined,
    given: Array<Literal | undefined>,
  ) => {
    if (!held) return;
    if (held.from === "conjoint") {
      if (!given.includes(0)) return;
      const none = renderExpression({ ...held.read, prop: "none" });
      return report(
        `\`${renderExpression(held.read)}\` is null when the none option was chosen, never 0, so comparing it with 0 does not find that choice. To test the none option, read \`${none}\`; to test that a profile was chosen, \`!${none}\``,
      );
    }
    for (const value of given) {
      // A value of another type is reported as that.
      if (typeof value !== "string" || held.values.includes(value)) continue;
      const lower = value.trim().toLowerCase();
      const meant = DEVICE_WORDS.get(lower) ?? lower;
      const known = held.values.includes(meant);
      // A list that also holds the right word finds what is meant.
      if (known && given.includes(meant)) continue;
      const listed = held.values.map((one) => JSON.stringify(one));
      report(
        `\`session.${held.field}\` is never ${JSON.stringify(value)}: it is ${listed.slice(0, -1).join(", ")} or ${listed.at(-1)}${known ? `. Compare it with ${JSON.stringify(meant)}` : ""}`,
      );
    }
  };
  const visit = (node: Node, at: Place): void => {
    switch (node.t) {
      case "call": {
        const [list, item] = node.args;
        if (
          node.callee.t === "ident" &&
          node.callee.name === "contains" &&
          list &&
          item
        ) {
          if (list.t === "arr")
            check(origin(item, at), list.items.map(literal));
          check(itemOrigin(list, at), [literal(item)]);
        }
        if (node.callee.t !== "ident") visit(node.callee, at);
        for (const argument of node.args) visit(argument, at);
        return;
      }
      case "bin":
        if (node.op === "==" || node.op === "!=") {
          check(origin(node.left, at), [literal(node.right)]);
          check(origin(node.right, at), [literal(node.left)]);
        }
        visit(node.left, at);
        return visit(node.right, at);
      case "member":
        visit(node.obj, at);
        if (node.computedKey) visit(node.computedKey, at);
        return;
      case "unary":
        return visit(node.arg, at);
      case "log":
        for (const child of node.children) visit(child, at);
        return;
      case "cond":
        for (const child of [node.test, node.cons, node.alt]) visit(child, at);
        return;
      case "arr":
        for (const item of node.items) visit(item, at);
        return;
      case "obj":
        for (const [, value] of node.entries) visit(value, at);
        return;
      case "tpl":
        for (const expression of node.exprs) visit(expression, at);
        return;
      case "arrow":
        return visit(
          node.body,
          bind(
            at,
            node.params.map((name) => [name, "any", undefined] as const),
          ),
        );
      case "listFor":
      case "objectFor": {
        visit(node.source, at);
        const inner = inFor(node, at);
        if (node.t === "listFor") visit(node.body, inner);
        else {
          visit(node.keyExpr, inner);
          visit(node.valueExpr, inner);
        }
        if (node.filter) visit(node.filter, inner);
        return;
      }
      default:
        return;
    }
  };
  visit(
    root,
    bind(
      { env, origins: new Map(), followed: [] },
      [...locals].map((name) => [name, "any", undefined] as const),
    ),
  );
}
