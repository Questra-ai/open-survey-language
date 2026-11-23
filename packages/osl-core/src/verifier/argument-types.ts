/**
 * Arguments of the wrong type, where the types are known.
 *
 * `contains`, `containsAny` and `containsAll` test whether a list holds a
 * value. Text is not a list: `contains(email.value, "@")` is an error, and
 * whether text holds a piece of text is asked with `regex`:
 * `regex("@", email.value) != null`.
 *
 * The functions that work on a list (`length`, `except`, `top`, `shuffle`,
 * `recode`, `join`, `formatList`) and a `for` take a list, never text. The
 * usual slip is to count with `regex`, which returns one match, the first,
 * as text (or null): `length(regex("[^ ]+", story.value))` counts the
 * characters of the first word, not the words. `regexall` returns every
 * match.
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
): void {
  const report = (reason: string) => {
    if (!findings.some((f) => f.path === path && f.reason === reason))
      findings.push({ path, level: "low", reason });
  };
  const visit = (n: Node, scope: TypeEnvironment): void => {
    const type = (inner: Node) => inferNodeType(inner, scope);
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
        if (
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
        return visit(n.arg, scope);
      case "bin":
        visit(n.left, scope);
        return visit(n.right, scope);
      case "log":
        for (const child of n.children) visit(child, scope);
        return;
      case "cond":
        visit(n.test, scope);
        visit(n.cons, scope);
        return visit(n.alt, scope);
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
        if (n.filter) visit(n.filter, inner);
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
        if (n.filter) visit(n.filter, inner);
        return;
      }
      case "tpl":
        for (const expression of n.exprs) visit(expression, scope);
        return;
      default:
        return;
    }
  };
  visit(node, {
    ...env,
    locals: new Map([
      ...(env.locals ?? []),
      ...[...locals].map((name) => [name, "any" as ValueType] as const),
    ]),
  });
}
