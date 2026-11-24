/**
 * Arguments of the wrong type, where the types are known.
 *
 * `contains`, `containsAny` and `containsAll` test whether a list holds a
 * value. Text is not a list: `contains(email.value, "@")` is an error, and
 * whether text holds a piece of text is asked with `regex`:
 * `regex("@", email.value) != null`.
 *
 * `contains` takes the list first and the value second. One value written
 * first and a list written second, as in `contains(Q8.value, [6, 98])` on a
 * `radio`, has them the wrong way round: whether the answer is one of the
 * listed values is `contains([6, 98], Q8.value)`. A number or true or false
 * written first is a warning, since a host may read the one value as a list
 * of one; text written first is the error above, with the reversed call as
 * what to write instead.
 *
 * The functions that work on a list (`length`, `except`, `top`, `shuffle`,
 * `recode`, `join`, `formatList`) and a `for` take a list, never text. The
 * usual slip is to count with `regex`, which returns one match, the first,
 * as text (or null): `length(regex("[^ \t\n\r]+", story.value))` counts the
 * characters of the first word, not the words. `regexall` returns every
 * match.
 *
 * Text written where true or false belongs, as the operand of `!`, `&&` or
 * `||` or the test of a conditional, is a warning: `!regex("@", email.value)`
 * reads an empty match as false on some hosts and not on others, and
 * `regex("@", email.value) == null` says what it means.
 *
 * A value whose type is unknown (`any`), such as a cell of a table that does
 * not declare its columns, is never reported.
 */
import type { Node } from "../expressions/index.ts";
import { renderExpression } from "../expressions/render.ts";
import {
  elementType,
  inferNodeType,
  type TypeEnvironment,
  type ValueType,
} from "../expressions/value-types.ts";
import type { Finding } from "../resources/registry.ts";

/** Functions that test whether a list holds values. */
const MEMBERSHIP: ReadonlySet<string> = new Set([
  "contains",
  "containsAny",
  "containsAll",
]);

/** Functions whose first argument is a list, other than the membership tests. */
const LIST_FIRST: ReadonlySet<string> = new Set([
  "length",
  "except",
  "top",
  "shuffle",
  "recode",
  "join",
  "formatList",
]);

const ONE_MATCH =
  "regex() returns one match, the first, as text (or null): it does not count matches. regexall() returns every match";

/** A call of `regex` written where a list belongs, as `regexall` instead. */
function asRegexall(node: Node): Node | undefined {
  if (node.t !== "call" || node.callee.t !== "ident") return undefined;
  if (node.callee.name !== "regex") return undefined;
  return { ...node, callee: { t: "ident", name: "regexall" } };
}

/** Why a list operation on text is wrong, and what to write instead. */
function textAsList(
  written: string,
  argument: Node,
  rewrite: (regexall: Node) => Node,
  counting: boolean,
): string {
  const regexall = asRegexall(argument);
  if (regexall)
    return `${written}, but ${ONE_MATCH}: \`${renderExpression(rewrite(regexall))}\``;
  return `${written}, and \`${renderExpression(argument)}\` is text. ${
    counting
      ? "To count the matches of a pattern in text, use regexall: `length(regexall(pattern, text))`"
      : "To work on the matches of a pattern in text, use regexall: `regexall(pattern, text)`"
  }`;
}

/** Whether a value is known to be text (an unanswered one may be null). */
export function isText(type: ValueType): boolean {
  if (type === "string") return true;
  if (typeof type !== "object" || type.type !== "union") return false;
  const options = type.options.filter((option) => option !== "null");
  return options.length > 0 && options.every(isText);
}

/** Whether a value is known to be one number, piece of text or true or false (or null). */
function isOneValue(type: ValueType): boolean {
  if (
    type === "string" ||
    type === "number" ||
    type === "integer" ||
    type === "boolean"
  )
    return true;
  if (typeof type !== "object" || type.type !== "union") return false;
  const options = type.options.filter((option) => option !== "null");
  return options.length > 0 && options.every(isOneValue);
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
        const first = n.args[0];
        const second = n.args[1];
        const reversed =
          name === "contains" &&
          !scope.locals?.has(name) &&
          first !== undefined &&
          second?.t === "arr" &&
          isOneValue(type(first));
        if (reversed) {
          const text = isText(type(first));
          report(
            `contains() tests whether a list, its first argument, holds a value, its second, and \`${renderExpression(first)}\` is ${text ? "text" : "one value"}, not a list. To test whether it is one of the listed values, write \`${renderExpression({ ...n, args: [second, first] })}\``,
            text ? "low" : "medium",
          );
        } else if (
          name !== undefined &&
          !scope.locals?.has(name) &&
          MEMBERSHIP.has(name) &&
          first !== undefined &&
          isText(type(first))
        ) {
          const text = renderExpression(first);
          report(
            `${name}() tests whether a list holds a value, and \`${text}\` is text. To test whether text holds a piece of text, ${membershipAlternative(name, text, n.args[1])}`,
          );
        }
        if (
          name !== undefined &&
          !scope.locals?.has(name) &&
          LIST_FIRST.has(name) &&
          first !== undefined &&
          isText(type(first))
        )
          report(
            textAsList(
              `${name}() takes a list`,
              first,
              (regexall) => ({ ...n, args: [regexall, ...n.args.slice(1)] }),
              name === "length",
            ),
          );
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
        if (isText(type(n.source)))
          report(
            textAsList(
              "a `for` reads a list",
              n.source,
              (regexall) => regexall,
              false,
            ),
          );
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
        if (isText(type(n.source)))
          report(
            textAsList(
              "a `for` reads a list",
              n.source,
              (regexall) => regexall,
              false,
            ),
          );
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
