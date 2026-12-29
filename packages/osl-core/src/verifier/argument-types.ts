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
 * `&&`, `||` and `!` take true or false, and so do the test of a
 * conditional and the `if` of a `for`. An operand of a known type that is not
 * exactly true or false is the same kind of error: `` `&&` takes true or
 * false; `email.value` is text ``. True, false or null, as an unanswered
 * true-or-false output, is one too: `x == true` reads null the same way on
 * every host, and `x` alone does not. The hint writes the test explicitly
 * (`!= null`, `length(x) > 0`, `!= 0`, `== true`, behind `x != null &&` for
 * a number or a list that may be null, so null still reads as false) or,
 * where the operator was choosing a value, as in `Q2.value || []`, writes
 * the conditional that chooses it; in a condition field, which never
 * chooses a value, only the test. A condition field read whole is checked
 * where its type is (`conditionFieldIssue`).
 *
 * A value whose type is unknown (`any`), such as a cell of a table that does
 * not declare its columns, is never reported, and neither is an element read
 * whole, which the element-read check reports.
 */
import type { Node } from "../expressions/index.ts";
import { renderExpression } from "../expressions/render.ts";
import {
  elementType,
  keyType,
  inferNodeType,
  truthOf,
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

/** The comparison operators: each compares two values of one type. */
const COMPARISONS: ReadonlySet<string> = new Set([
  "==",
  "!=",
  "<",
  "<=",
  ">",
  ">=",
]);

/** The kind of one value a comparison reads: text, a number, or true or false; undefined for any other. */
function scalarKind(
  type: ValueType,
): "text" | "number" | "boolean" | undefined {
  if (type === "string") return "text";
  if (type === "number" || type === "integer") return "number";
  if (type === "boolean") return "boolean";
  return undefined;
}

/**
 * The kinds a value of known type may take, null left out; undefined when
 * any of them is not one value of a known kind (unknown, a list, a record or
 * an element), which leaves the comparison unreported.
 */
function scalarKinds(type: ValueType): Set<string> | undefined {
  const kinds = new Set<string>();
  for (const option of options(type)) {
    if (option === "null") continue;
    const kind = scalarKind(option);
    if (kind === undefined) return undefined;
    kinds.add(kind);
  }
  return kinds.size > 0 ? kinds : undefined;
}

/** Whether a node reads a conjoint whole, whose `.value` is the number of the chosen profile. */
function conjointRead(node: Node, type: (inner: Node) => ValueType): boolean {
  const read = type(node);
  return (
    typeof read === "object" &&
    read.type === "object" &&
    read.element === "conjoint"
  );
}

/**
 * Whether arithmetic is of operands whose types are known: the type of
 * `a + b` is taken as a number whatever `a` and `b` are, so a sum of unknown
 * values is no known number.
 */
function knownArithmetic(
  node: Node,
  type: (inner: Node) => ValueType,
): boolean {
  if (node.t !== "bin" || COMPARISONS.has(node.op)) return true;
  return [node.left, node.right].every(
    (side) =>
      scalarKinds(type(side)) !== undefined && knownArithmetic(side, type),
  );
}

/** A value's type in words: `a number`, `text`, `a list`. */
function describeType(type: ValueType): string {
  if (truthOf(type) === "nullable") return "true, false or null";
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

/** What reads a value as true or false, as a finding names it. */
type Reader = "&&" | "||" | "!" | "test" | "filter" | "field";
const READERS: Record<Reader, string> = {
  "&&": "`&&` takes true or false",
  "||": "`||` takes true or false",
  "!": "`!` takes true or false",
  test: "the test of a conditional takes true or false",
  filter: "the `if` of a `for` takes true or false",
  field: "this field takes true or false",
};

const NULL: Node = { t: "lit", v: null };
const compare = (left: Node, op: string, right: Node): Node => ({
  t: "bin",
  op,
  left,
  right,
});
const lengthOf = (items: Node): Node => ({
  t: "call",
  callee: { t: "ident", name: "length" },
  args: [items],
});

/** Whether a value of known type may also be null, as an unanswered one. */
const mayBeNull = (type: ValueType): boolean =>
  typeof type === "object" &&
  type.type === "union" &&
  type.options.includes("null") &&
  type.options.some((option) => option !== "null");

/**
 * The explicit test for a value read as true or false, as true for exactly
 * the values that read as true before: `x == true` for true, false or null;
 * `x != 0` for a number, `length(x) > 0` for a list and `x != ""` for text,
 * each guarded by `x != null &&` when the value may be null; `x != null` for
 * text that may be null, a choice or a record. `negated` gives the test that
 * stands for `!x`.
 */
function explicitTest(value: Node, type: ValueType, negated: boolean): Node {
  if (truthOf(type) === "nullable")
    return compare(value, negated ? "!=" : "==", { t: "lit", v: true });
  const values = options(type);
  const nullable = mayBeNull(type);
  let test: Node | undefined;
  if (values.every(isList))
    test = compare(lengthOf(value), negated ? "==" : ">", { t: "lit", v: 0 });
  else if (
    values.every((option) => option === "number" || option === "integer")
  )
    test = compare(value, negated ? "==" : "!=", { t: "lit", v: 0 });
  else if (!nullable && values.every((option) => option === "string"))
    test = compare(value, negated ? "==" : "!=", { t: "lit", v: "" });
  if (!test) return compare(value, negated ? "==" : "!=", NULL);
  if (!nullable) return test;
  // Null read as false before: keep it so, and never test null itself.
  return negated
    ? { t: "log", op: "||", children: [compare(value, "==", NULL), test] }
    : { t: "log", op: "&&", children: [compare(value, "!=", NULL), test] };
}

/** A hint that writes `value`'s test explicitly. */
function compareHint(value: Node, type: ValueType, negated: boolean): string {
  if (type === "null") return `Write \`${negated}\` or \`${!negated}\``;
  const test = renderExpression(explicitTest(value, type, negated));
  const hint = negated
    ? `Write \`${renderExpression({ t: "unary", op: "!", arg: value })}\` as \`${test}\``
    : `Compare it: \`${test}\``;
  return asRegexall(value)
    ? `regex() gives the match, or null when nothing matches. ${hint}`
    : hint;
}

/** The finding for a value of known type where true or false belongs. */
function conditionIssue(
  reader: Reader,
  value: Node,
  type: ValueType,
  hint = compareHint(value, type, reader === "!"),
): string | undefined {
  const truth = truthOf(type);
  if (truth === "boolean" || truth === "unknown") return undefined;
  const described =
    truth === "other" && mayBeNull(type)
      ? `${describeType(type)} or null`
      : describeType(type);
  return `${READERS[reader]}; \`${renderExpression(value)}\` is ${described}. ${hint}`;
}

/**
 * A condition field (`when`, a validation `expression`, `disabled`) read
 * whole: a value of known type that is not exactly true or false there is
 * an error, with the explicit test as its hint.
 */
export function conditionFieldIssue(
  node: Node,
  type: ValueType,
): string | undefined {
  return conditionIssue("field", node, type);
}

/**
 * Where a node is read: as true or false (an operand of `&&`, `||` or `!`,
 * a test, a filter), as a value (an argument, a list item), as the whole of
 * a `${…}` slot of content, which writes it as text, or at the root of a
 * field, which may be either.
 */
type Reading = "condition" | "value" | "piped" | "root";

export function checkArgumentTypes(
  node: Node,
  path: string,
  env: TypeEnvironment,
  findings: Finding[],
  /** Names bound by the expression's surroundings, of unknown type. */
  locals: ReadonlySet<string> = new Set(),
  /**
   * How the whole is read: `field` when the field may read it either way,
   * `piped` when a `${…}` slot of content writes it as text, `test` when it
   * is the test of a conditional (an `%{if …}` directive), `condition` when
   * it is a condition field such as `when`, whose whole is reported where
   * its type is checked (`conditionFieldIssue`).
   */
  root: "field" | "piped" | "test" | "condition" = "field",
): void {
  const report = (reason: string, level: Finding["level"] = "low") => {
    if (!findings.some((f) => f.path === path && f.reason === reason))
      findings.push({ path, level, reason });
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
    const items = elementType(listType);
    // A list of coded records still holds whole records, even when drawn
    // from choices. Suggest a projection only if every item has that code.
    if (
      fn === "contains" &&
      options(given).every((value) => scalarKind(value) === "number") &&
      options(items).every(
        (item) =>
          typeof item === "object" &&
          item.type === "object" &&
          !item.element &&
          scalarKind(item.fields.value ?? "any") === "number",
      )
    ) {
      const source = renderExpression(list);
      const code = renderExpression(argument);
      return report(
        `\`${source}\` holds records and \`${code}\` is a number. To compare their numeric codes, use \`contains([for item in ${source} : item.value], ${code})\`.`,
        "medium",
      );
    }
    if (!knownAndNot(items, isList)) return;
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
   * The operands of `&&` and `||` that are not true or false. Where the
   * operator chooses a value, as `email.answered && email.value` or
   * `Q2.value || []`, one finding carries the conditional that chooses it;
   * at the root of a field, which may read the whole either way, the hint
   * gives both forms.
   */
  const checkLogical = (
    n: Extract<Node, { t: "log" }>,
    reading: Reading,
    type: (inner: Node) => ValueType,
  ) => {
    const types = n.children.map(type);
    const truths = types.map(truthOf);
    const fits = (at: number) =>
      truths[at] === "boolean" || truths[at] === "unknown";
    const last = n.children.length - 1;
    const rest = (children: Node[]): Node =>
      children.length === 1 ? children[0]! : { ...n, children };
    let chosen: { at: number; conditional: Node } | undefined;
    // Null is no value to choose: `a && null` is reported as it stands.
    if (reading !== "condition" && !types.includes("null")) {
      if (
        n.op === "&&" &&
        truths[last] === "other" &&
        n.children.slice(0, last).every((_, at) => fits(at))
      )
        chosen = {
          at: last,
          conditional: {
            t: "cond",
            test: rest(n.children.slice(0, last)),
            cons: n.children[last]!,
            // A slot writes text, where null cannot be written.
            alt: reading === "piped" ? { t: "lit", v: "" } : NULL,
          },
        };
      else if (n.op === "||" && truths.every((truth) => truth === "other"))
        chosen = {
          at: 0,
          conditional: n.children.slice(0, last).reduceRight<Node>(
            (alt, value) => ({
              t: "cond",
              test: compare(value, "!=", NULL),
              cons: value,
              alt,
            }),
            n.children[last]!,
          ),
        };
    }
    if (chosen) {
      const value = n.children[chosen.at]!;
      const written = `write a conditional: \`${renderExpression(chosen.conditional)}\``;
      const issue = conditionIssue(
        n.op,
        value,
        types[chosen.at]!,
        reading === "root"
          ? `${compareHint(value, types[chosen.at]!, false)}; or, to choose a value, ${written}`
          : `To choose a value, ${written}`,
      );
      if (issue) report(issue);
      return;
    }
    n.children.forEach((child, at) => {
      const issue = conditionIssue(n.op, child, types[at]!);
      if (issue) report(issue);
    });
  };
  /**
   * A comparison of two values whose kinds are known and differ, such as a
   * number with text: they are never equal, and no order holds between them.
   * Null compares with anything. Comparing a conjoint's `.value`, the number
   * of the chosen profile, with text points to `.none`.
   */
  const checkComparison = (
    n: Extract<Node, { t: "bin" }>,
    type: (inner: Node) => ValueType,
  ) => {
    const left = type(n.left);
    const right = type(n.right);
    const leftKinds = scalarKinds(left);
    const rightKinds = scalarKinds(right);
    if (!leftKinds || !rightKinds) return;
    if (!knownArithmetic(n.left, type) || !knownArithmetic(n.right, type))
      return;
    if ([...leftKinds].some((kind) => rightKinds.has(kind))) return;
    const noneHint = [n.left, n.right].some(
      (side, at) =>
        side.t === "member" &&
        side.prop === "value" &&
        isText(at === 0 ? right : left) &&
        conjointRead(side.obj, type),
    )
      ? ". A conjoint's `.value` is the number of the chosen profile, and null when the none option was chosen: to test the none option, read `.none`"
      : "";
    report(
      `\`${n.op}\` compares values of one type; \`${renderExpression(n.left)}\` is ${describeType(left)} and \`${renderExpression(n.right)}\` is ${describeType(right)}, so ${n.op === "!=" ? "they always differ" : n.op === "==" ? "they are never equal" : "no order holds between them"}${noneHint}`,
    );
  };
  const visit = (
    n: Node,
    scope: TypeEnvironment,
    reading: Reading = "value",
  ): void => {
    const type = (inner: Node) => inferNodeType(inner, scope);
    const condition = (reader: Reader, operand: Node, inner = scope) => {
      const issue = conditionIssue(
        reader,
        operand,
        inferNodeType(operand, inner),
      );
      if (issue) report(issue);
    };
    const bind = (names: Array<string | null>, bound: ValueType) => ({
      ...scope,
      locals: new Map([
        ...(scope.locals ?? []),
        ...names
          .filter((name): name is string => name !== null)
          .map((name) => [name, bound] as const),
      ]),
    });
    /** A `for`'s item and key: the key is an index of a list, a key of a record. */
    const bindFor = (
      n: Extract<Node, { t: "listFor" | "objectFor" }>,
    ): TypeEnvironment => {
      const source = type(n.source);
      const items = bind([n.valueVar], elementType(source));
      if (n.keyVar === null) return items;
      return {
        ...items,
        locals: new Map([...(items.locals ?? []), [n.keyVar, keyType(source)]]),
      };
    };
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
        condition("!", n.arg);
        return visit(n.arg, scope, "condition");
      case "bin":
        if (COMPARISONS.has(n.op)) checkComparison(n, type);
        visit(n.left, scope);
        return visit(n.right, scope);
      case "log":
        checkLogical(n, reading, type);
        for (const child of n.children) visit(child, scope, "condition");
        return;
      case "cond":
        condition("test", n.test);
        visit(n.test, scope, "condition");
        visit(n.cons, scope, reading);
        return visit(n.alt, scope, reading);
      case "arr":
        for (const item of n.items) visit(item, scope);
        return;
      case "obj":
        for (const [, value] of n.entries) visit(value, scope);
        return;
      case "arrow":
        return visit(n.body, bind(n.params, "any"), "root");
      case "listFor": {
        visit(n.source, scope);
        checkCollection(n.source, type);
        const inner = bindFor(n);
        visit(n.body, inner);
        if (n.filter) {
          condition("filter", n.filter, inner);
          visit(n.filter, inner, "condition");
        }
        return;
      }
      case "objectFor": {
        visit(n.source, scope);
        checkCollection(n.source, type);
        const inner = bindFor(n);
        visit(n.keyExpr, inner);
        visit(n.valueExpr, inner);
        if (n.filter) {
          condition("filter", n.filter, inner);
          visit(n.filter, inner, "condition");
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
  const scope: TypeEnvironment = {
    ...env,
    locals: new Map([
      ...(env.locals ?? []),
      ...[...locals].map((name) => [name, "any" as ValueType] as const),
    ]),
  };
  if (root === "test") {
    const issue = conditionIssue("test", node, inferNodeType(node, scope));
    if (issue) report(issue);
  }
  visit(
    node,
    scope,
    root === "field" ? "root" : root === "piped" ? "piped" : "condition",
  );
}
