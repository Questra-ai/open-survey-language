/**
 * Finite choice list expansion shared by platform adapters.
 *
 * Platforms cannot create truly dynamic answer rows in their export formats,
 * so a `choices` expression compiles as an exhaustive list of every choice it
 * can produce, each with a `when` that says when it is shown. Groups written
 * in a literal list are kept.
 */

import {
  parseExpression,
  type Node as OslExpressionNode,
} from "./expressions/index.ts";
import {
  flattenChoices,
  isChoiceGroup,
  mapChoiceEntries,
  type ChoiceGroup,
  type ChoiceEntry,
  type ChoiceOrder,
} from "./shared/choice.ts";
import type {
  Choice,
  ChoiceListResource,
  ChoiceEntriesSource,
  VarResource,
  Identifier,
  CheckboxResource,
  MatrixResource,
  RadioResource,
  RankResource,
  SampleItem,
  SampleResource,
} from "./types.ts";

export type ChoiceInputResource =
  RadioResource | CheckboxResource | RankResource;

export type ChoiceVarResource = Extract<
  VarResource,
  { type: "single" | "multi" }
>;

export interface ChoiceSourceRegistry {
  choiceLists: ReadonlyMap<string, ChoiceListResource>;
  choiceInputs: ReadonlyMap<string, ChoiceInputResource>;
  choiceVars: ReadonlyMap<string, ChoiceVarResource>;
  matrices: ReadonlyMap<string, MatrixResource>;
  samples?: ReadonlyMap<string, SampleResource>;
  varResources?: ReadonlyMap<string, VarResource>;
}

export type ExpandChoiceSourceResult =
  | {
      kind: "static";
      choices: ChoiceEntry[];
      /**
       * Runtime presentation order inherited from another element: the
       * order its choices (`<name>.shown`) or a matrix's rows were shown in.
       */
      sourceOrder?: { sourceName: Identifier };
    }
  /** `choices = <list>.choices`: the whole of a `choiceList`, unchanged. */
  | { kind: "insert"; listName: Identifier }
  | { kind: "unsupported"; reason: string };

export function expandChoiceSource(
  source: ChoiceEntriesSource,
  ctx: ChoiceSourceRegistry,
): ExpandChoiceSourceResult {
  if (source.kind === "static")
    return { kind: "static", choices: source.choices };
  const parsed = parseExpression(source.expression);
  if (
    parsed.ok &&
    parsed.node.t === "member" &&
    parsed.node.prop === "choices" &&
    parsed.node.obj.t === "ident" &&
    ctx.choiceLists.has(parsed.node.obj.name)
  )
    return { kind: "insert", listName: parsed.node.obj.name as Identifier };
  return expandExpressionChoiceSource(source.expression, ctx);
}

function choicesFromSampleItems(items: SampleItem[]): Choice[] {
  return items.map((item) => ({
    value: item.value,
    label: typeof item.label === "string" ? item.label : String(item.value),
    ...(item.randomizeExempt === true ? { locked: true as const } : {}),
  }));
}

/** A choice-backed var's choices as a list: their bucket `when` is not shown-ness. */
function varChoices(varResource: ChoiceVarResource): ChoiceEntriesSource {
  if (varResource.choices.kind !== "static") return varResource.choices;
  return {
    kind: "static",
    choices: varResource.choices.choices.map(
      ({ when: _when, ...choice }) => choice,
    ),
  };
}

/** Add a condition to every choice's `when`. */
function gateEntries(entries: ChoiceEntry[], gate: string): ChoiceEntry[] {
  return mapChoiceEntries<Choice, ChoiceGroup>(entries, (choice) => ({
    ...choice,
    when: mergeWhen(choice.when, gate),
  }));
}

function expandExpressionChoiceSource(
  expression: string,
  ctx: ChoiceSourceRegistry,
): ExpandChoiceSourceResult {
  const parsed = parseExpression(expression);
  if (!parsed.ok) {
    return {
      kind: "unsupported",
      reason: `expression parse failed: ${parsed.error}`,
    };
  }

  return expandExpressionNode(parsed.node, ctx);
}

type StaticResult = Extract<ExpandChoiceSourceResult, { kind: "static" }>;

/**
 * Expand a parsed choice-producing expression node into a finite static
 * choice list (or `unsupported`).
 *
 * Supported shapes:
 *   - identity list comps over known sources (`[for c in Q.shown : c if …]`)
 *   - list comps mapping a literal list of values to Choice objects
 *     (`[for y in [2010, 2009] : { value = y, label = "${y}" }]`)
 *   - ternaries over finite branches
 *   - `concat(…)` of finite choice arrays and literal choices (piped
 *     selections plus appended static options, etc.)
 *   - `except(source, value | values)` stripping sentinel codes by `.value`
 *   - inline arrays of Choice and group object literals
 *   - bare known sources (`Q.selected`, `Q.shown`, `Q.choices`, list idents, …)
 */
function expandExpressionNode(
  node: OslExpressionNode,
  ctx: ChoiceSourceRegistry,
): ExpandChoiceSourceResult {
  if (node.t === "listFor") {
    if (node.keyVar !== null) {
      return {
        kind: "unsupported",
        reason: "two-variable list comprehensions are not supported",
      };
    }
    const finite =
      node.source.t === "arr"
        ? literalListSource(node.source)
        : finiteChoicesFromSource(node.source, ctx);
    if (isIdentityBody(node.body, node.valueVar)) {
      return expandFilteredFiniteSource(finite, node.filter, node.valueVar);
    }
    return expandMappedFiniteSource(
      finite,
      node.body,
      node.filter,
      node.valueVar,
    );
  }

  // Conditional choice expressions (`test ? a.choices : b.choices : []`)
  // cannot stay dynamic in a static export, so flatten the whole ternary
  // chain into one exhaustive list, guarding each branch's choices with the
  // predicate(s) that select it.
  if (node.t === "cond") {
    const choices = expandConditionalChoiceSource(node, ctx);
    if (choices) return { kind: "static", choices };
    return {
      kind: "unsupported",
      reason:
        "conditional choice expression branches do not all resolve to finite known choice sources",
    };
  }

  if (node.t === "call") {
    const concatenated = expandConcatChoices(node, ctx);
    if (concatenated) return concatenated;
    const shuffled = expandShuffleOfChoices(node, ctx);
    if (shuffled) return shuffled;
    const excepted = expandExceptChoices(node, ctx);
    if (excepted) return excepted;
  }

  if (node.t === "arr") {
    const literal = choicesFromLiteralArray(node);
    if (literal) return { kind: "static", choices: literal };
    if (node.items.length === 0) return { kind: "static", choices: [] };
  }

  const finite = finiteChoicesFromSource(node, ctx);
  if (finite) {
    return {
      kind: "static",
      choices: finite.choices,
      ...(finite.sourceOrder ? { sourceOrder: finite.sourceOrder } : {}),
    };
  }

  return {
    kind: "unsupported",
    reason: "expression does not resolve to a finite known choice source",
  };
}

/** Map a finite choice source through a literal Choice object expression. */
function expandMappedFiniteSource(
  finite: FiniteChoiceSource | null,
  body: OslExpressionNode,
  filter: OslExpressionNode | undefined,
  iterName: string,
): ExpandChoiceSourceResult {
  if (!finite || body.t !== "obj") {
    return {
      kind: "unsupported",
      reason: "mapped choice source must be finite and return a Choice object",
    };
  }
  const choices: Choice[] = [];
  for (const source of flattenChoices<Choice>(finite.choices)) {
    const substituted = substituteIterator(
      body,
      iterName,
      source,
      finite.scalarValues,
    );
    const mapped = choiceFromObjectLiteral(foldLiteralConditions(substituted));
    if (!mapped) {
      return {
        kind: "unsupported",
        reason: "mapped Choice value and label must resolve to literals",
      };
    }
    const predicate =
      filter &&
      substituteIterator(filter, iterName, source, finite.scalarValues);
    const folded = predicate && tryFoldBoolean(predicate);
    if (folded === false) continue;
    if (mapped.when) mapped.when = mergeWhen(source.when, mapped.when);
    else if (source.when !== undefined) mapped.when = source.when;
    if (predicate && folded !== true) {
      mapped.when = mergeWhen(mapped.when, renderExpression(predicate));
    }
    choices.push(mapped);
  }
  return { kind: "static", choices };
}

function foldLiteralConditions(node: OslExpressionNode): OslExpressionNode {
  if (node.t === "cond") {
    const verdict = tryFoldBoolean(node.test);
    if (verdict !== undefined)
      return foldLiteralConditions(verdict ? node.cons : node.alt);
  }
  if (node.t === "obj") {
    return {
      ...node,
      entries: node.entries.map(([key, value]) => [
        key,
        foldLiteralConditions(value),
      ]),
    };
  }
  return node;
}

/**
 * `concat(a, b, …)` — concatenate finite choice arrays into one exhaustive
 * export list. An argument may also be one literal choice or group object,
 * which is appended without losing its visibility conditions.
 */
function expandConcatChoices(
  node: Extract<OslExpressionNode, { t: "call" }>,
  ctx: ChoiceSourceRegistry,
): ExpandChoiceSourceResult | null {
  if (node.callee.t !== "ident" || node.callee.name !== "concat") return null;
  if (node.args.length === 0) return null;
  const out: ChoiceEntry[] = [];
  for (const arg of node.args) {
    const entry = arg.t === "obj" ? entryFromObjectLiteral(arg) : null;
    if (entry) {
      out.push(entry);
      continue;
    }
    const expanded = expandExpressionNode(arg, ctx);
    if (expanded.kind !== "static") {
      return {
        kind: "unsupported",
        reason:
          "concat() arguments do not all resolve to finite known choice sources or literal choices",
      };
    }
    out.push(...expanded.choices);
  }
  return { kind: "static", choices: out };
}

/**
 * `shuffle(<finite choice array>)` — expand the argument; call-site order
 * randomization is tracked by {@link expandLoopSource} via `randomizeOrder`.
 */
function expandShuffleOfChoices(
  node: Extract<OslExpressionNode, { t: "call" }>,
  ctx: ChoiceSourceRegistry,
): ExpandChoiceSourceResult | null {
  if (node.callee.t !== "ident" || node.callee.name !== "shuffle") return null;
  if (node.args.length !== 1) return null;
  return expandExpressionNode(node.args[0]!, ctx);
}

/**
 * `except(Q.selected, 99)` / `except(Q.selected, [9, 10])` — drop choices
 * whose `.value` is in the exclude set. Mirrors the runtime `except` builtin
 * for Choice arrays.
 */
function expandExceptChoices(
  node: Extract<OslExpressionNode, { t: "call" }>,
  ctx: ChoiceSourceRegistry,
): ExpandChoiceSourceResult | null {
  if (node.callee.t !== "ident" || node.callee.name !== "except") return null;
  if (node.args.length !== 2) return null;

  const source = expandExpressionNode(node.args[0]!, ctx);
  if (source.kind !== "static") {
    return {
      kind: "unsupported",
      reason:
        "except() source does not resolve to a finite known choice source",
    };
  }

  const excluded = literalChoiceValues(node.args[1]!);
  if (!excluded) {
    return {
      kind: "unsupported",
      reason:
        "except() exclude argument must be a literal value or array of literal values",
    };
  }

  return {
    kind: "static",
    choices: mapChoiceEntries<Choice, ChoiceGroup>(source.choices, (choice) =>
      excluded.has(choiceValueKey(choice.value)) ? null : choice,
    ),
  };
}

function choicesFromLiteralArray(
  node: Extract<OslExpressionNode, { t: "arr" }>,
): ChoiceEntry[] | null {
  const choices: ChoiceEntry[] = [];
  for (const item of node.items) {
    const expanded = choicesFromArrayItem(item);
    if (!expanded) return null;
    choices.push(...expanded);
  }
  return choices;
}

function choicesFromArrayItem(node: OslExpressionNode): ChoiceEntry[] | null {
  const literal = entryFromObjectLiteral(node);
  if (literal) return [literal];
  if (node.t !== "cond") return null;
  const yes = choicesFromArrayItem(node.cons);
  const no = choicesFromArrayItem(node.alt);
  if (!yes || !no) return null;
  const gate = renderExpression(node.test);
  return [...gateEntries(yes, `(${gate})`), ...gateEntries(no, `!(${gate})`)];
}

/** A literal choice, or a literal group `{ key, label, order?, locked?, choices }`. */
function entryFromObjectLiteral(node: OslExpressionNode): ChoiceEntry | null {
  if (node.t !== "obj") return null;
  const entries = new Map(node.entries);
  if (entries.has("value")) return choiceFromObjectLiteral(node);
  const key = entries.get("key");
  const label = entries.get("label");
  const choices = entries.get("choices");
  if (
    key?.t !== "lit" ||
    typeof key.v !== "string" ||
    label?.t !== "lit" ||
    typeof label.v !== "string" ||
    choices?.t !== "arr"
  )
    return null;
  const members: Choice[] = [];
  for (const item of choices.items) {
    const choice = choiceFromObjectLiteral(item);
    if (!choice) return null;
    members.push(choice);
  }
  const order = entries.get("order");
  const group: ChoiceGroup = {
    key: key.v,
    label: label.v,
    ...(order?.t === "lit" && typeof order.v === "string"
      ? { order: order.v as ChoiceOrder }
      : {}),
    choices: members,
  };
  if (literalTrueFlag(entries.get("locked"))) group.locked = true;
  return group;
}

function choiceFromObjectLiteral(node: OslExpressionNode): Choice | null {
  if (node.t !== "obj") return null;
  const entries = new Map(node.entries);
  const valueNode = entries.get("value");
  const labelNode = entries.get("label");
  if (!valueNode || valueNode.t !== "lit") return null;
  if (
    typeof valueNode.v !== "string" &&
    typeof valueNode.v !== "number" &&
    typeof valueNode.v !== "boolean"
  ) {
    return null;
  }
  if (!labelNode || labelNode.t !== "lit" || typeof labelNode.v !== "string") {
    return null;
  }

  const choice: Choice = {
    value: valueNode.v,
    label: labelNode.v,
  };

  const locked = literalTrueFlag(entries.get("locked"));
  if (locked) choice.locked = true;
  const exclusive = literalTrueFlag(entries.get("exclusive"));
  if (exclusive) choice.exclusive = true;

  const whenNode = entries.get("when");
  if (whenNode) {
    // Allow either a string lit or a bare expression node.
    choice.when =
      whenNode.t === "lit" && typeof whenNode.v === "string"
        ? whenNode.v
        : renderExpression(whenNode);
  }

  const otherSpecify = otherSpecifyFromLiteral(entries.get("otherSpecify"));
  if (otherSpecify !== undefined) choice.otherSpecify = otherSpecify;

  const terminate = terminateFromLiteral(entries.get("terminate"));
  if (terminate !== undefined) choice.terminate = terminate;

  return choice;
}

function literalTrueFlag(node: OslExpressionNode | undefined): boolean {
  return node?.t === "lit" && node.v === true;
}

/** `otherSpecify = true` → `{}`; `otherSpecify = { prompt = "…" }` → object. */
function otherSpecifyFromLiteral(
  node: OslExpressionNode | undefined,
): Choice["otherSpecify"] | undefined {
  if (!node) return undefined;
  if (node.t === "lit" && node.v === true) return {};
  if (node.t !== "obj") return undefined;

  const entries = new Map(node.entries);
  const out: NonNullable<Choice["otherSpecify"]> = {};
  const promptNode = entries.get("prompt");
  if (promptNode?.t === "lit" && typeof promptNode.v === "string")
    out.prompt = promptNode.v;
  const requiredNode = entries.get("required");
  if (requiredNode) {
    if (requiredNode.t !== "lit" || typeof requiredNode.v !== "boolean")
      throw new Error("Choice.otherSpecify.required must be a literal boolean");
    out.required = requiredNode.v;
  }
  return out;
}

/** `terminate = { outcome = nonBuyer }` → `{ outcome: "nonBuyer" }`. */
function terminateFromLiteral(
  node: OslExpressionNode | undefined,
): Choice["terminate"] | undefined {
  if (node?.t !== "obj") return undefined;
  const outcome = new Map(node.entries).get("outcome");
  return outcome?.t === "ident" ? { outcome: outcome.name } : undefined;
}

/** Literal choice values from `99` or `[9, 10]`. */
function literalChoiceValues(node: OslExpressionNode): Set<string> | null {
  if (node.t === "lit") {
    if (
      typeof node.v === "string" ||
      typeof node.v === "number" ||
      typeof node.v === "boolean"
    ) {
      return new Set([choiceValueKey(node.v)]);
    }
    return null;
  }
  if (node.t !== "arr") return null;
  const values = new Set<string>();
  for (const item of node.items) {
    if (
      item.t !== "lit" ||
      (typeof item.v !== "string" &&
        typeof item.v !== "number" &&
        typeof item.v !== "boolean")
    ) {
      return null;
    }
    values.add(choiceValueKey(item.v));
  }
  return values;
}

function choiceValueKey(value: Choice["value"]): string {
  return `${typeof value}:${String(value)}`;
}

/**
 * Flatten a conditional (ternary) choice expression into a single guarded
 * choice list. Each `cons` branch is reached only when its `test` is true and
 * every prior test was false, so its choices are guarded by
 * `!(prevTest_0) && … && (test_i)`. The terminal `alt` (often `[]`) inherits
 * the negation of every preceding test.
 *
 * Returns `null` when any non-empty branch does not resolve to a finite known
 * choice source, so the caller can fall back to `unsupported`.
 */
function expandConditionalChoiceSource(
  node: Extract<OslExpressionNode, { t: "cond" }>,
  ctx: ChoiceSourceRegistry,
): ChoiceEntry[] | null {
  const out: ChoiceEntry[] = [];
  const priorNegations: string[] = [];
  let cur: OslExpressionNode = node;

  while (cur.t === "cond") {
    const testStr = `(${renderExpression(cur.test)})`;
    const branch = guardedBranchChoices(cur.cons, ctx, [
      ...priorNegations,
      testStr,
    ]);
    if (branch === null) return null;
    out.push(...branch);
    priorNegations.push(`!${testStr}`);
    cur = cur.alt;
  }

  const elseBranch = guardedBranchChoices(cur, ctx, priorNegations);
  if (elseBranch === null) return null;
  out.push(...elseBranch);
  return out;
}

/**
 * Resolve one conditional branch to its (guarded) choices. An empty array
 * literal contributes no choices; inline Choice object arrays and any other
 * finite known source have each choice's `when` merged with the
 * conjunction of `guardParts`.
 */
function guardedBranchChoices(
  source: OslExpressionNode,
  ctx: ChoiceSourceRegistry,
  guardParts: string[],
): ChoiceEntry[] | null {
  const expanded = expandExpressionNode(source, ctx);
  if (expanded.kind !== "static") return null;
  if (guardParts.length === 0) return expanded.choices;
  return gateEntries(expanded.choices, guardParts.join(" && "));
}

function expandFilteredFiniteSource(
  finite: FiniteChoiceSource | null,
  filter: OslExpressionNode | undefined,
  iterName: string,
): ExpandChoiceSourceResult {
  if (!finite) {
    return {
      kind: "unsupported",
      reason: "filter source does not resolve to a finite known choice source",
    };
  }

  const order: Pick<StaticResult, "sourceOrder"> = finite.sourceOrder
    ? { sourceOrder: finite.sourceOrder }
    : {};
  if (filter === undefined) {
    return { kind: "static", choices: finite.choices, ...order };
  }

  const choices = mapChoiceEntries<Choice, ChoiceGroup>(
    finite.choices,
    (choice) => {
      const substituted = substituteIterator(
        filter,
        iterName,
        choice,
        finite.scalarValues,
      );
      const folded = tryFoldBoolean(substituted);
      if (folded === false) return null;
      if (folded === true) return choice;
      return {
        ...choice,
        when: mergeWhen(choice.when, renderExpression(substituted)),
      };
    },
  );
  return { kind: "static", choices, ...order };
}

/**
 * Constant-fold simple boolean expressions after iterator substitution so
 * compile-time filters like `c.value != 11` or `!contains([99], c.value)` can
 * drop (or keep) choices rather than emitting dead `when` conditions.
 */
function tryFoldBoolean(node: OslExpressionNode): boolean | undefined {
  if (node.t === "lit" && typeof node.v === "boolean") return node.v;

  if (node.t === "unary" && node.op === "!") {
    const inner = tryFoldBoolean(node.arg);
    return inner === undefined ? undefined : !inner;
  }

  if (node.t === "call") {
    const contains = tryFoldContainsCall(node);
    if (contains !== undefined) return contains;
  }

  if (node.t === "bin") {
    if (
      node.left.t === "lit" &&
      node.right.t === "lit" &&
      (node.op === "==" ||
        node.op === "!=" ||
        node.op === "===" ||
        node.op === "!==" ||
        node.op === "<" ||
        node.op === "<=" ||
        node.op === ">" ||
        node.op === ">=")
    ) {
      const left = node.left.v;
      const right = node.right.v;
      switch (node.op) {
        case "==":
        case "===":
          return left === right;
        case "!=":
        case "!==":
          return left !== right;
        case "<":
          return typeof left === "number" && typeof right === "number"
            ? left < right
            : undefined;
        case "<=":
          return typeof left === "number" && typeof right === "number"
            ? left <= right
            : undefined;
        case ">":
          return typeof left === "number" && typeof right === "number"
            ? left > right
            : undefined;
        case ">=":
          return typeof left === "number" && typeof right === "number"
            ? left >= right
            : undefined;
      }
    }
    return undefined;
  }

  if (node.t === "log") {
    const parts = node.children.map(tryFoldBoolean);
    if (node.op === "&&") {
      if (parts.includes(false)) return false;
      return parts.every((part) => part === true) ? true : undefined;
    }
    if (node.op === "||") {
      if (parts.includes(true)) return true;
      return parts.every((part) => part === false) ? false : undefined;
    }
  }

  return undefined;
}

/** Fold `contains([lits…], lit)` after iterator substitution. */
function tryFoldContainsCall(
  node: Extract<OslExpressionNode, { t: "call" }>,
): boolean | undefined {
  if (node.callee.t !== "ident" || node.callee.name !== "contains") {
    return undefined;
  }
  if (node.args.length !== 2) return undefined;

  const haystack = literalChoiceValues(node.args[0]!);
  const needle = node.args[1]!;
  if (
    !haystack ||
    needle.t !== "lit" ||
    (typeof needle.v !== "string" &&
      typeof needle.v !== "number" &&
      typeof needle.v !== "boolean")
  ) {
    return undefined;
  }
  return haystack.has(choiceValueKey(needle.v));
}

type FiniteChoiceSource = {
  choices: ChoiceEntry[];
  sourceOrder?: { sourceName: Identifier };
  /** The iterator yields primitive values rather than Choice objects. */
  scalarValues?: boolean;
};

/** String/number literal values (including negative numbers), or null otherwise. */
function literalScalarValues(
  items: readonly OslExpressionNode[],
): Array<string | number> | null {
  const values: Array<string | number> = [];
  for (const item of items) {
    // The expression parser represents negative numbers as unary-minus nodes.
    if (
      item.t === "unary" &&
      item.op === "-" &&
      item.arg.t === "lit" &&
      typeof item.arg.v === "number"
    ) {
      values.push(-item.arg.v);
      continue;
    }
    if (
      item.t !== "lit" ||
      (typeof item.v !== "string" && typeof item.v !== "number")
    ) {
      return null;
    }
    values.push(item.v);
  }
  return values;
}

/** A loop over a literal list (`[for y in [2010, 2009] : …]`) is finite and unconditional. */
function literalListSource(
  node: Extract<OslExpressionNode, { t: "arr" }>,
): FiniteChoiceSource | null {
  const values = literalScalarValues(node.items);
  return values
    ? {
        scalarValues: true,
        choices: values.map((value) => ({ value, label: String(value) })),
      }
    : null;
}

/** Resolve a Choice-array var alias without recursing through cycles. */
function choicesFromArrayVar(
  name: string,
  ctx: ChoiceSourceRegistry,
): FiniteChoiceSource | null {
  const varResource = ctx.varResources?.get(name);
  if (
    !varResource ||
    varResource.type !== "array" ||
    !("expression" in varResource)
  ) {
    return null;
  }
  const remainingVars = new Map(ctx.varResources);
  remainingVars.delete(name);
  const expanded = expandExpressionChoiceSource(varResource.expression, {
    ...ctx,
    varResources: remainingVars,
  });
  return expanded.kind === "static" ? { choices: expanded.choices } : null;
}

function finiteChoicesFromSource(
  node: OslExpressionNode,
  ctx: ChoiceSourceRegistry,
): FiniteChoiceSource | null {
  if (node.t === "ident") {
    const list = ctx.choiceLists.get(node.name);
    if (list) return { choices: list.choices };

    const varResource = ctx.choiceVars.get(node.name);
    if (varResource) {
      const finite = choicesFromChoiceSource(varResource.choices, ctx);
      if (!finite) return null;
      return {
        choices: mapChoiceEntries<Choice, ChoiceGroup>(
          finite.choices,
          ({ when: _bucket, ...choice }) => ({
            ...choice,
            when: varSelectedWhen(varResource, choice),
          }),
        ),
      };
    }

    const input = ctx.choiceInputs.get(node.name);
    if (input) return choicesFromChoiceSource(input.choices, ctx);

    // Primitive/array vars (e.g. shuffle([{ value, label }, …]) aliases
    // used as forEach.over) — re-expand the stored expression.
    return choicesFromArrayVar(node.name, ctx);
  }

  if (node.t !== "member") return null;
  if (node.obj.t !== "ident") return null;

  const owner = node.obj.name;
  switch (node.prop) {
    case "rows": {
      const matrix = ctx.matrices.get(owner);
      const finite = matrix ? choicesFromChoiceSource(matrix.rows, ctx) : null;
      return finite
        ? { ...finite, sourceOrder: { sourceName: owner as Identifier } }
        : null;
    }
    case "cols": {
      const matrix = ctx.matrices.get(owner);
      return matrix ? choicesFromChoiceSource(matrix.cols, ctx) : null;
    }
    case "choices": {
      const list = ctx.choiceLists.get(owner);
      if (list) return { choices: list.choices };
      const varResource = ctx.choiceVars.get(owner);
      if (varResource)
        return choicesFromChoiceSource(varChoices(varResource), ctx);
      const input = ctx.choiceInputs.get(owner);
      return input ? choicesFromChoiceSource(input.choices, ctx) : null;
    }
    case "shown": {
      // The choices in the order this respondent saw them.
      const input = ctx.choiceInputs.get(owner);
      const finite = input ? choicesFromChoiceSource(input.choices, ctx) : null;
      return finite
        ? {
            choices: flattenChoices<Choice>(finite.choices),
            sourceOrder: { sourceName: owner as Identifier },
          }
        : null;
    }
    case "selected":
      return selectedChoicesFromNamedSource(owner, ctx);
    case "value": {
      // Array vars over literal values are finite even when their filter
      // depends on respondent answers. Keep the actual membership as a row
      // visibility condition while expanding every possible value.
      const varResource = ctx.varResources?.get(owner);
      if (
        !varResource ||
        varResource.type !== "array" ||
        !("expression" in varResource)
      )
        return null;
      const parsed = parseExpression(varResource.expression);
      if (!parsed.ok) return null;
      const list = parsed.node;
      if (
        list.t !== "listFor" ||
        list.keyVar !== null ||
        list.body.t !== "ident" ||
        list.body.name !== list.valueVar ||
        list.source.t !== "arr"
      ) {
        // `.value` can also contain Choice objects, including mapped selected
        // answers and other finite Choice-array aliases (not just scalar codes).
        return choicesFromArrayVar(owner, ctx);
      }
      const values = literalScalarValues(list.source.items);
      if (!values) return null;
      return {
        scalarValues: true,
        choices: values.map((value) => ({
          value,
          label: String(value),
          when: `contains(${owner}.value, ${renderExpression(literalNode(value))})`,
        })),
      };
    }
    case "items": {
      const sample = ctx.samples?.get(owner);
      return sample ? { choices: choicesFromSampleItems(sample.items) } : null;
    }
    default:
      return null;
  }
}

function choicesFromChoiceSource(
  source: ChoiceEntriesSource,
  ctx: ChoiceSourceRegistry,
): FiniteChoiceSource | null {
  if (source.kind === "static") return { choices: source.choices };
  const expanded = expandExpressionChoiceSource(source.expression, ctx);
  return expanded.kind === "static" ? { choices: expanded.choices } : null;
}

function isIdentityBody(node: OslExpressionNode, iterName: string): boolean {
  return node.t === "ident" && node.name === iterName;
}

function substituteIterator(
  node: OslExpressionNode,
  iterName: string,
  choice: Choice,
  scalar = false,
): OslExpressionNode {
  switch (node.t) {
    case "ident":
      return node.name === iterName
        ? scalar
          ? literalNode(choice.value)
          : choiceObjectNode(choice)
        : node;
    case "member": {
      if (node.obj.t === "ident" && node.obj.name === iterName) {
        if (node.prop === "value") return literalNode(choice.value);
        if (node.prop === "label") return literalNode(choice.label);
      }
      if (node.computed) {
        const parsedProp = parseExpression(node.prop);
        if (parsedProp.ok) {
          return {
            ...node,
            obj: substituteIterator(node.obj, iterName, choice, scalar),
            prop: renderExpression(
              substituteIterator(parsedProp.node, iterName, choice, scalar),
            ),
          };
        }
      }
      return {
        ...node,
        obj: substituteIterator(node.obj, iterName, choice, scalar),
      };
    }
    case "call":
      return {
        ...node,
        callee: substituteIterator(node.callee, iterName, choice, scalar),
        args: node.args.map((arg) =>
          substituteIterator(arg, iterName, choice, scalar),
        ),
      };
    case "unary":
      return {
        ...node,
        arg: substituteIterator(node.arg, iterName, choice, scalar),
      };
    case "bin":
      return {
        ...node,
        left: substituteIterator(node.left, iterName, choice, scalar),
        right: substituteIterator(node.right, iterName, choice, scalar),
      };
    case "log":
      return {
        ...node,
        children: node.children.map((child) =>
          substituteIterator(child, iterName, choice, scalar),
        ),
      };
    case "cond":
      return {
        ...node,
        test: substituteIterator(node.test, iterName, choice, scalar),
        cons: substituteIterator(node.cons, iterName, choice, scalar),
        alt: substituteIterator(node.alt, iterName, choice, scalar),
      };
    case "arr":
      return {
        ...node,
        items: node.items.map((item) =>
          substituteIterator(item, iterName, choice, scalar),
        ),
      };
    case "obj":
      return {
        ...node,
        entries: node.entries.map(([key, value]) => [
          key,
          substituteIterator(value, iterName, choice, scalar),
        ]),
      };
    case "arrow":
      if (node.params.includes(iterName)) return node;
      return {
        ...node,
        body: substituteIterator(node.body, iterName, choice, scalar),
      };
    case "listFor":
      if (node.valueVar === iterName || node.keyVar === iterName) return node;
      return {
        ...node,
        source: substituteIterator(node.source, iterName, choice, scalar),
        body: substituteIterator(node.body, iterName, choice, scalar),
        ...(node.filter
          ? {
              filter: substituteIterator(node.filter, iterName, choice, scalar),
            }
          : {}),
      };
    case "objectFor":
      if (node.valueVar === iterName || node.keyVar === iterName) return node;
      return {
        ...node,
        source: substituteIterator(node.source, iterName, choice, scalar),
        keyExpr: substituteIterator(node.keyExpr, iterName, choice, scalar),
        valueExpr: substituteIterator(node.valueExpr, iterName, choice, scalar),
        ...(node.filter
          ? {
              filter: substituteIterator(node.filter, iterName, choice, scalar),
            }
          : {}),
      };
    case "tpl": {
      const exprs = node.exprs.map((expr) =>
        substituteIterator(expr, iterName, choice, scalar),
      );
      const parts = exprs.map((expr) =>
        expr.t === "lit" && expr.v !== null ? String(expr.v) : undefined,
      );
      if (parts.includes(undefined)) return { ...node, exprs };
      return literalNode(
        node.quasis
          .map((quasi, index) => quasi + (parts[index] ?? ""))
          .join(""),
      );
    }
    case "lit":
      return typeof node.v === "string"
        ? literalNode(interpolateIterator(node.v, iterName, choice, scalar))
        : node;
    case "unknown":
      return node;
  }
}

const ITERATOR_REFERENCE =
  /\$\{\s*([A-Za-z_][A-Za-z0-9_]*)(?:\.(value|label))?\s*\}/g;

/**
 * The parser keeps an HCL-style `"${y}"` inside an expression as a plain
 * string, but it means the loop value. Resolve the iterator's references so
 * static exports get concrete labels; other `${…}` pipes stay as authored.
 */
function interpolateIterator(
  text: string,
  iterName: string,
  choice: Choice,
  scalar: boolean,
): string {
  if (!text.includes("${")) return text;
  return text.replace(
    ITERATOR_REFERENCE,
    (match, name: string, prop: string | undefined) => {
      if (name !== iterName) return match;
      if (prop === "label") return choice.label;
      if (prop === "value" || scalar) return String(choice.value);
      return match;
    },
  );
}

function choiceObjectNode(choice: Choice): OslExpressionNode {
  return {
    t: "obj",
    entries: [
      ["value", literalNode(choice.value)],
      ["label", literalNode(choice.label)],
    ],
  };
}

function literalNode(value: Choice["value"] | string): OslExpressionNode {
  return { t: "lit", v: value };
}

function renderExpression(node: OslExpressionNode): string {
  switch (node.t) {
    case "lit":
      return JSON.stringify(node.v);
    case "ident":
      return node.name;
    case "member":
      return node.computed
        ? `${renderExpression(node.obj)}[${node.prop}]`
        : `${renderExpression(node.obj)}.${node.prop}`;
    case "call":
      return `${renderExpression(node.callee)}(${node.args.map(renderExpression).join(", ")})`;
    case "unary":
      return `${node.op}${renderExpression(node.arg)}`;
    case "bin":
      return `${renderExpression(node.left)} ${node.op} ${renderExpression(node.right)}`;
    case "log":
      return node.children
        .map((child) => renderExpression(child))
        .join(` ${node.op} `);
    case "cond":
      return `${renderExpression(node.test)} ? ${renderExpression(node.cons)} : ${renderExpression(node.alt)}`;
    case "arr":
      return `[${node.items.map(renderExpression).join(", ")}]`;
    case "obj":
      return `{ ${node.entries
        .map(([key, value]) => `${key}: ${renderExpression(value)}`)
        .join(", ")} }`;
    case "arrow":
      return `(${node.params.join(", ")}) => ${renderExpression(node.body)}`;
    case "listFor": {
      const filter = node.filter ? ` if ${renderExpression(node.filter)}` : "";
      return `[for ${node.valueVar} in ${renderExpression(node.source)} : ${renderExpression(node.body)}${filter}]`;
    }
    case "objectFor": {
      const filter = node.filter ? ` if ${renderExpression(node.filter)}` : "";
      const spread = node.grouping ? "..." : "";
      return `{for ${node.valueVar} in ${renderExpression(node.source)} : ${renderExpression(node.keyExpr)} => ${renderExpression(node.valueExpr)}${spread}${filter}}`;
    }
    case "tpl":
      return node.quasis
        .map((quasi, index) =>
          index < node.exprs.length
            ? `${JSON.stringify(quasi).slice(1, -1)}\${${renderExpression(node.exprs[index]!)}}`
            : JSON.stringify(quasi).slice(1, -1),
        )
        .join("");
    case "unknown":
      return node.raw;
  }
}

function selectedChoicesFromNamedSource(
  sourceName: string,
  ctx: ChoiceSourceRegistry,
): FiniteChoiceSource | null {
  const input = ctx.choiceInputs.get(sourceName);
  if (input) {
    const finite = choicesFromChoiceSource(input.choices, ctx);
    if (!finite) return null;
    return {
      choices: flattenChoices<Choice>(finite.choices).map((choice) => ({
        ...choice,
        when: mergeWhen(choice.when, selectedPredicate(input, choice.value)),
      })),
    };
  }

  const varResource = ctx.choiceVars.get(sourceName);
  if (!varResource) return null;
  const finite = choicesFromChoiceSource(varChoices(varResource), ctx);
  if (!finite) return null;
  return {
    choices: flattenChoices<Choice>(finite.choices).map((choice) => ({
      ...choice,
      when: varSelectedWhen(varResource, choice),
    })),
  };
}

function selectedPredicate(
  input: ChoiceInputResource,
  value: Choice["value"],
): string {
  return input.kind === "radio"
    ? `${input.name}.value == ${JSON.stringify(value)}`
    : `contains(${input.name}, ${JSON.stringify(value)})`;
}

function varSelectedWhen(
  varResource: ChoiceVarResource,
  choice: Choice,
): string {
  // `.selected` on a choice-backed var means "this bucket was punched
  // at runtime" — reference the var binding itself, not the upstream
  // `when` predicates that drove the punch.
  return varResource.type === "single"
    ? `${varResource.name}.value == ${JSON.stringify(choice.value)}`
    : `contains(${varResource.name}, ${JSON.stringify(choice.value)})`;
}

function mergeWhen(existing: string | undefined, added: string): string {
  return existing ? `(${existing}) && (${added})` : added;
}
