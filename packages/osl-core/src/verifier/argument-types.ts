/**
 * Arguments of the wrong type, where the types are known.
 *
 * A function's argument types come from its registry entry
 * (`ExpressionFunctionSpec.arguments`). A list parameter, such as the first
 * argument of `contains` or `length`, given a value whose type is known and
 * is not a list (a number, text, true or false, a choice, a record) is an
 * error: `contains() takes a list as its first argument; \`x\` is a number`.
 * A parameter that is a list or one number, as each argument of `sum`, `min`
 * and `max`, given a value of another known type is the same error.
 * A parameter that is one item of another argument's list, as the second
 * argument of `contains`, given a list is an error too, unless that list's
 * items are themselves lists. A `for` reads a list or a record, and a
 * collection of another known type is the same error.
 *
 * Some type errors carry a hint after the error: text where a list belongs
 * points to `regex` and `regexall`, and `contains(x, [a, b])`, where `x` is
 * one item of the list's type, points to `contains([a, b], x)`. The hint
 * never changes the finding or its level.
 *
 * Text written where true or false belongs, as the operand of `!`, `&&` or
 * `||` or the test of a conditional, is a warning: `!regex("@", email.value)`
 * reads an empty match as false on some hosts and not on others, and
 * `regex("@", email.value) == null` says what it means.
 *
 * A value whose type is unknown (`any`), such as a cell of a table that does
 * not declare its columns, is never reported, and neither is an element read
 * whole, which the element-read check reports.
 */
import type { Node } from "../expressions/index.ts";
import { renderExpression } from "../expressions/render.ts";
import {
  elementType,
  inferNodeType,
  valueTypeAssignable,
  type TypeEnvironment,
  type ValueType,
} from "../expressions/value-types.ts";
import {
  STANDARD_FUNCTIONS,
  type ArgumentType,
  type ExpressionFunctionSpec,
} from "../expressions/functions.ts";
import type { Finding } from "../resources/registry.ts";

const FUNCTIONS: ReadonlyMap<string, ExpressionFunctionSpec> = new Map(
  STANDARD_FUNCTIONS.map((spec) => [spec.name, spec]),
);

/** Functions that test whether a list holds values. */
const MEMBERSHIP: ReadonlySet<string> = new Set([
  "contains",
  "containsAny",
  "containsAll",
]);

const POSITIONS = ["first", "second", "third", "fourth", "fifth"];
const position = (at: number): string => POSITIONS[at] ?? `${at + 1}th`;

const ONE_MATCH =
  "regex() returns one match, the first, as text (or null): it does not count matches. regexall() returns every match";

/** A call of `regex` written where a list belongs, as `regexall` instead. */
function asRegexall(node: Node): Node | undefined {
  if (node.t !== "call" || node.callee.t !== "ident") return undefined;
  if (node.callee.name !== "regex") return undefined;
  return { ...node, callee: { t: "ident", name: "regexall" } };
}

/** What to write instead of text where a list belongs. */
function textAsListHint(
  argument: Node,
  rewrite: (regexall: Node) => Node,
  counting: boolean,
): string {
  const regexall = asRegexall(argument);
  if (regexall)
    return `${ONE_MATCH}: \`${renderExpression(rewrite(regexall))}\``;
  return counting
    ? "To count the matches of a pattern in text, use regexall: `length(regexall(pattern, text))`"
    : "To work on the matches of a pattern in text, use regexall: `regexall(pattern, text)`";
}

/** Whether a value is known to be text (an unanswered one may be null). */
export function isText(type: ValueType): boolean {
  if (type === "string") return true;
  if (typeof type !== "object" || type.type !== "union") return false;
  const options = type.options.filter((option) => option !== "null");
  return options.length > 0 && options.every(isText);
}

/** The types a value may have, unanswered (null) left out unless it is all. */
function options(type: ValueType): ValueType[] {
  if (typeof type !== "object" || type.type !== "union") return [type];
  const values = type.options.filter((option) => option !== "null");
  return values.length ? values : [...type.options];
}

const isList = (type: ValueType): boolean =>
  typeof type === "object" && type.type === "array";
const isListOrNumber = (type: ValueType): boolean =>
  isList(type) || type === "number" || type === "integer";
const isRecord = (type: ValueType): boolean =>
  typeof type === "object" &&
  (type.type === "record" || type.type === "object");
/** An element read whole: reported by the element-read check, not here. */
const isElement = (type: ValueType): boolean =>
  typeof type === "object" &&
  type.type === "object" &&
  type.element !== undefined;

/**
 * Whether a value's type is known and no option of it is accepted: an
 * unknown (`any`) option, or an element read whole, leaves it unreported.
 */
function knownAndNot(
  type: ValueType,
  accepted: (option: ValueType) => boolean,
): boolean {
  const values = options(type);
  return values.every(
    (option) => option !== "any" && !isElement(option) && !accepted(option),
  );
}

/** Whether `item` is one value of the kind the list `list` holds. */
function isItemOf(item: ValueType, list: ValueType): boolean {
  if (!options(list).every(isList)) return false;
  const items = elementType(list);
  return valueTypeAssignable(item, items) || valueTypeAssignable(items, item);
}

/** A value's type in words: `a number`, `text`, `a list`. */
function describeType(type: ValueType): string {
  const words = options(type).map((option): string => {
    if (option === "string") return "text";
    if (option === "number" || option === "integer") return "a number";
    if (option === "boolean") return "true or false";
    if (option === "null") return "null";
    if (option === "any") return "unknown";
    if (option.type === "array") return "a list";
    if (
      option.type === "object" &&
      "value" in option.fields &&
      "label" in option.fields
    )
      return "a choice";
    return "a record";
  });
  return [...new Set(words)].join(" or ");
}

/** `.` → `\.`: a piece of text as a portable pattern that matches it. */
function patternFor(text: string): string {
  return text.replace(/[\\^$.|?*+()[\]{}]/g, "\\$&");
}

function stringLiterals(node: Node | undefined): string[] | undefined {
  if (node?.t === "lit" && typeof node.v === "string") return [node.v];
  if (node?.t !== "arr") return undefined;
  const items = node.items.map((item) =>
    item.t === "lit" && typeof item.v === "string" ? item.v : undefined,
  );
  return items.every((item) => item !== undefined)
    ? (items as string[])
    : undefined;
}

/** The `regex` test that asks what a membership call on text meant. */
function membershipAlternative(
  fn: string,
  text: string,
  value: Node | undefined,
): string {
  const pieces = stringLiterals(value);
  const test = (pattern: string) =>
    `regex(${JSON.stringify(pattern)}, ${text}) != null`;
  if (!pieces || pieces.length === 0)
    return `use regex: \`${test("pattern")}\``;
  if (fn === "contains")
    return `use regex: \`${test(patternFor(pieces[0]!))}\``;
  if (fn === "containsAny")
    return `use regex, such as \`${test(pieces.map(patternFor).join("|"))}\``;
  return `use regex, such as \`${pieces.map((piece) => test(patternFor(piece))).join(" && ")}\``;
}

export function checkArgumentTypes(
  node: Node,
  path: string,
  env: TypeEnvironment,
  findings: Finding[],
  /** Names bound by the expression's surroundings, of unknown type. */
  locals: ReadonlySet<string> = new Set(),
  /**
   * The field reads the whole expression as true or false, such as `when`
   * or a validation `expression`.
   */
  wholeIsCondition = false,
): void {
  const report = (reason: string, level: Finding["level"] = "low") => {
    if (!findings.some((f) => f.path === path && f.reason === reason))
      findings.push({ path, level, reason });
  };
  // Text where true or false belongs.
  const textAsCondition = (
    operand: Node,
    negated: boolean,
    scope: TypeEnvironment,
  ) => {
    if (!isText(inferNodeType(operand, scope))) return;
    const written = renderExpression(operand);
    const test = `${written} ${negated ? "==" : "!="} null`;
    report(
      asRegexall(operand)
        ? `\`${written}\` is a match, text or null, not true or false, and an empty match may read as false: test it with \`${test}\``
        : `\`${written}\` is text, not true or false, and hosts differ on which text reads as true: compare it, such as \`${test}\``,
      "medium",
    );
  };
  /** `expected` and `given` as one finding, with a hint when there is one. */
  const typeError = (
    expected: string,
    argument: Node,
    given: ValueType,
    hint?: string,
  ) =>
    report(
      `${expected}; \`${renderExpression(argument)}\` is ${describeType(given)}${hint ? `. ${hint}` : ""}`,
    );
  const checkArgument = (
    fn: string,
    call: Extract<Node, { t: "call" }>,
    at: number,
    argument: Node,
    expected: ArgumentType,
    type: (inner: Node) => ValueType,
  ) => {
    const given = type(argument);
    const nth = position(at);
    if (expected === "list or number") {
      if (!knownAndNot(given, isListOrNumber)) return;
      return typeError(
        `${fn}() takes a list or a number as its ${nth} argument`,
        argument,
        given,
      );
    }
    if (expected === "list") {
      if (!knownAndNot(given, isList)) return;
      const other = call.args[at === 0 ? 1 : 0];
      const otherType = other ? type(other) : "any";
      let hint: string | undefined;
      // `contains(x, [a, b])` with `x` one item of the list's type.
      if (at === 0 && fn === "contains" && other && isItemOf(given, otherType))
        hint = `To test whether \`${renderExpression(argument)}\` is one of the listed values: \`${renderExpression({ ...call, args: [other, argument] })}\``;
      // `containsAny(list, x)` with `x` one item of the list's type.
      else if (
        at === 1 &&
        MEMBERSHIP.has(fn) &&
        other &&
        isItemOf(given, otherType)
      )
        hint = `To test whether \`${renderExpression(other)}\` holds one value: \`${renderExpression({ ...call, callee: { t: "ident", name: "contains" }, args: [other, argument] })}\``;
      else if (isText(given))
        hint =
          MEMBERSHIP.has(fn) && at === 0
            ? `To test whether text holds a piece of text, ${membershipAlternative(fn, renderExpression(argument), call.args[1])}`
            : textAsListHint(
                argument,
                (regexall) => ({
                  ...call,
                  args: call.args.map((arg, index) =>
                    index === at ? regexall : arg,
                  ),
                }),
                fn === "length",
              );
      return typeError(
        `${fn}() takes a list as its ${nth} argument`,
        argument,
        given,
        hint,
      );
    }
    // One item of the list at `expected.itemOf`: a list there is wrong
    // unless that list's items are lists.
    const list = call.args[expected.itemOf];
    if (!list) return;
    const listType = type(list);
    if (!options(listType).every(isList)) return;
    if (!knownAndNot(elementType(listType), isList)) return;
    if (!options(given).every(isList)) return;
    typeError(
      `${fn}() takes one item of its ${position(expected.itemOf)} argument, \`${renderExpression(list)}\`, as its ${nth} argument`,
      argument,
      given,
      MEMBERSHIP.has(fn)
        ? "To test for several values at once, use containsAny or containsAll"
        : undefined,
    );
  };
  /** A `for` reads a list or a record. */
  const checkCollection = (source: Node, type: (inner: Node) => ValueType) => {
    const given = type(source);
    if (!knownAndNot(given, (option) => isList(option) || isRecord(option)))
      return;
    typeError(
      "a `for` reads a list or a record",
      source,
      given,
      isText(given)
        ? textAsListHint(source, (regexall) => regexall, false)
        : undefined,
    );
  };
  /**
   * `asCondition`: `n` is read as true or false. The operand of `!`, the
   * test of a conditional, the filter of a `for` and every operand of `&&`
   * and `||` but the last are; the last is only when the whole is, since
   * `ok && Q1.value` in a slot pipes `Q1.value`.
   */
  const visit = (
    n: Node,
    scope: TypeEnvironment,
    asCondition = false,
  ): void => {
    const type = (inner: Node) => inferNodeType(inner, scope);
    const condition = (operand: Node, negated: boolean) =>
      textAsCondition(operand, negated, scope);
    const bind = (names: Array<string | null>, bound: ValueType) => ({
      ...scope,
      locals: new Map([
        ...(scope.locals ?? []),
        ...names
          .filter((name): name is string => name !== null)
          .map((name) => [name, bound] as const),
      ]),
    });
    switch (n.t) {
      case "call": {
        const name = n.callee.t === "ident" ? n.callee.name : undefined;
        const spec =
          name !== undefined && !scope.locals?.has(name)
            ? FUNCTIONS.get(name)
            : undefined;
        if (spec)
          n.args.forEach((argument, at) => {
            const expected = spec.arguments?.[at] ?? spec.otherArguments;
            if (expected)
              checkArgument(spec.name, n, at, argument, expected, type);
          });
        if (n.callee.t !== "ident") visit(n.callee, scope);
        for (const argument of n.args) visit(argument, scope);
        return;
      }
      case "member":
        visit(n.obj, scope);
        if (n.computedKey) visit(n.computedKey, scope);
        return;
      case "unary":
        if (n.op !== "!") return visit(n.arg, scope);
        condition(n.arg, true);
        return visit(n.arg, scope, true);
      case "bin":
        visit(n.left, scope);
        return visit(n.right, scope);
      case "log": {
        const logical = n.op === "&&" || n.op === "||";
        n.children.forEach((child, index) => {
          const read =
            logical && (asCondition || index < n.children.length - 1);
          if (read) condition(child, false);
          visit(child, scope, read);
        });
        return;
      }
      case "cond":
        condition(n.test, false);
        visit(n.test, scope, true);
        visit(n.cons, scope, asCondition);
        return visit(n.alt, scope, asCondition);
      case "arr":
        for (const item of n.items) visit(item, scope);
        return;
      case "obj":
        for (const [, value] of n.entries) visit(value, scope);
        return;
      case "arrow":
        return visit(n.body, bind(n.params, "any"));
      case "listFor": {
        visit(n.source, scope);
        checkCollection(n.source, type);
        const inner = bind([n.valueVar, n.keyVar], elementType(type(n.source)));
        visit(n.body, inner);
        if (n.filter) {
          textAsCondition(n.filter, false, inner);
          visit(n.filter, inner, true);
        }
        return;
      }
      case "objectFor": {
        visit(n.source, scope);
        checkCollection(n.source, type);
        const inner = bind([n.valueVar, n.keyVar], elementType(type(n.source)));
        visit(n.keyExpr, inner);
        visit(n.valueExpr, inner);
        if (n.filter) {
          textAsCondition(n.filter, false, inner);
          visit(n.filter, inner, true);
        }
        return;
      }
      case "tpl":
        for (const expression of n.exprs) visit(expression, scope);
        return;
      default:
        return;
    }
  };
  visit(
    node,
    {
      ...env,
      locals: new Map([
        ...(env.locals ?? []),
        ...[...locals].map((name) => [name, "any" as ValueType] as const),
      ]),
    },
    wholeIsCondition,
  );
}
