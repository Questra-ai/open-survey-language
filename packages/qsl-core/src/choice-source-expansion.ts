/**
 * Finite ChoiceSource expansion shared by platform adapters.
 *
 * Platforms cannot create truly dynamic answer rows in their export formats,
 * so selected carry-forward compiles as an exhaustive upstream option list
 * with per-choice visibility predicates.
 */

import {
  parseExpression,
  type Node as QuestraExpressionNode,
} from "./expressions/index.ts";
import { resolveFromSelectionsOrder } from "./selection-order.ts";
import type {
  Choice,
  ChoiceListResource,
  ChoiceSource,
  ComputeResource,
  Identifier,
  ManyOfResource,
  MatrixResource,
  OneOfResource,
  OrderOfResource,
  SampleItem,
  SampleResource,
} from "./types.ts";

export type ChoiceInputResource =
  OneOfResource | ManyOfResource | OrderOfResource;

export type ChoiceComputeResource = Extract<
  ComputeResource,
  { type: "single" | "multi" }
>;

export interface ChoiceSourceRegistry {
  choiceLists: ReadonlyMap<string, ChoiceListResource>;
  choiceInputs: ReadonlyMap<string, ChoiceInputResource>;
  choiceComputes: ReadonlyMap<string, ChoiceComputeResource>;
  matrices: ReadonlyMap<string, MatrixResource>;
  samples?: ReadonlyMap<string, SampleResource>;
  computes?: ReadonlyMap<string, ComputeResource>;
}

/** Resolved binding for `flatten(<sample>.assigned)` or a compute alias. */
export type SampleFlattenBinding = {
  sampleName: string;
  /** IR identifier whose runtime value is the flat assigned array. */
  valuesRef: string;
};

export type FromSelectionsCarryForwardOrder =
  "sourceOrder" | "random" | "docOrder";

export type ExpandChoiceSourceResult =
  | {
      kind: "static";
      choices: Choice[];
      /** Runtime presentation order inherited from a producer matrix's rows. */
      sourceOrder?: { sourceName: Identifier };
    }
  | { kind: "insert"; choices: Extract<ChoiceSource, { kind: "fromList" }> }
  | {
      kind: "carryForward";
      sourceName: Identifier;
      order: FromSelectionsCarryForwardOrder;
      filter?: string;
    }
  | { kind: "unsupported"; reason: string };

export function expandChoiceSource(
  source: ChoiceSource,
  ctx: ChoiceSourceRegistry,
): ExpandChoiceSourceResult {
  switch (source.kind) {
    case "static":
      return { kind: "static", choices: source.choices };
    case "fromList":
      if (source.filter === undefined) {
        return { kind: "insert", choices: source };
      }
      return expandFilteredFiniteSource(
        finiteChoicesFromSource({ t: "ident", name: source.listName }, ctx),
        parseFilterExpression(source.filter),
        "choice",
      );
    case "fromSelections":
      return expandFromSelectionsChoiceSource(source, ctx);
    case "expression":
      return expandExpressionChoiceSource(source.expression, ctx);
  }
}

function expandFromSelectionsChoiceSource(
  source: Extract<ChoiceSource, { kind: "fromSelections" }>,
  ctx: ChoiceSourceRegistry,
): ExpandChoiceSourceResult {
  const input = ctx.choiceInputs.get(source.sourceName);
  const compute = ctx.choiceComputes.get(source.sourceName);
  if (!input && !compute) {
    return {
      kind: "unsupported",
      reason: `fromSelections source "${source.sourceName}" is not a known choice input or choice-backed compute`,
    };
  }

  const order = resolveFromSelectionsOrder(source);
  if (order === "sourceOrder") {
    return {
      kind: "carryForward",
      sourceName: source.sourceName,
      order,
      ...(source.filter !== undefined ? { filter: source.filter } : {}),
    };
  }

  const selected = selectedChoicesFromNamedSource(source.sourceName, ctx);
  if (!selected) {
    return {
      kind: "unsupported",
      reason: `fromSelections source "${source.sourceName}" does not resolve to a finite known choice source`,
    };
  }

  return expandFilteredFiniteSource(
    selected,
    parseFilterExpression(source.filter),
    "choice",
  );
}

export function resolveSampleFlattenBinding(
  expression: string,
  ctx: Pick<ChoiceSourceRegistry, "samples" | "computes">,
  depth = 0,
): SampleFlattenBinding | undefined {
  if (!ctx.samples || depth > 4) return undefined;
  const trimmed = expression.trim();

  const flattenMatch = trimmed.match(
    /^flatten\(\s*([A-Za-z_][A-Za-z0-9_]*)\.(assigned|items)\s*\)$/,
  );
  if (flattenMatch && ctx.samples.has(flattenMatch[1]!)) {
    return { sampleName: flattenMatch[1]!, valuesRef: trimmed };
  }

  const identMatch = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)$/);
  if (!identMatch) return undefined;

  const name = identMatch[1]!;
  const compute = ctx.computes?.get(name);
  if (!compute || !("expression" in compute)) return undefined;

  const inner = resolveSampleFlattenBinding(compute.expression, ctx, depth + 1);
  if (!inner) return undefined;
  return { sampleName: inner.sampleName, valuesRef: name };
}

function expandSampleFlattenChoices(
  binding: SampleFlattenBinding,
  ctx: ChoiceSourceRegistry,
): ExpandChoiceSourceResult {
  const sample = ctx.samples?.get(binding.sampleName);
  if (!sample) {
    return {
      kind: "unsupported",
      reason: `sample "${binding.sampleName}" not found`,
    };
  }

  return {
    kind: "static",
    choices: choicesFromSampleItems(sample.items).map((choice) => ({
      ...choice,
      showIf: mergeShowIf(
        undefined,
        `contains(${binding.valuesRef}, ${renderExpression(literalNode(choice.value))})`,
      ),
    })),
  };
}

function choicesFromSampleItems(items: SampleItem[]): Choice[] {
  return items.map((item) => ({
    value: item.value,
    label: typeof item.label === "string" ? item.label : String(item.value),
    ...(item.group !== undefined ? { group: item.group } : {}),
    ...(item.randomizeExempt === true ? { lockPosition: true as const } : {}),
  }));
}

function expandExpressionChoiceSource(
  expression: string,
  ctx: ChoiceSourceRegistry,
): ExpandChoiceSourceResult {
  const sampleFlatten = resolveSampleFlattenBinding(expression, ctx);
  if (sampleFlatten) {
    return expandSampleFlattenChoices(sampleFlatten, ctx);
  }

  const parsed = parseExpression(expression);
  if (!parsed.ok) {
    return {
      kind: "unsupported",
      reason: `expression parse failed: ${parsed.error}`,
    };
  }

  return expandExpressionNode(parsed.node, ctx);
}

/**
 * Expand a parsed choice-producing expression node into a finite static
 * choice list (or `unsupported`).
 *
 * Supported shapes:
 *   - identity list comps over known sources (`[for c in Q.selected : c if …]`)
 *   - list comps mapping a literal list of values to Choice objects
 *     (`[for y in [2010, 2009] : { value = y, label = "${y}" }]`)
 *   - ternaries over finite branches
 *   - `flatten([…])` of finite choice arrays (piped selections + appended
 *     static options, etc.)
 *   - `except(source, value | values)` stripping sentinel codes by `.value`
 *   - inline arrays of Choice object literals
 *   - bare known sources (`Q.selected`, `Q.choices`, list idents, …)
 */
function expandExpressionNode(
  node: QuestraExpressionNode,
  ctx: ChoiceSourceRegistry,
): ExpandChoiceSourceResult {
  // Resolve assignments at every depth, including nested flatten/concat branches.
  if (node.t === "call" || node.t === "ident") {
    const binding = resolveSampleFlattenBinding(renderExpression(node), ctx);
    if (binding) return expandSampleFlattenChoices(binding, ctx);
  }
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
  // predicate(s) that select it. Mirrors the carry-forward philosophy of an
  // upstream option list + per-choice visibility predicates.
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
    const appended = expandAppendChoice(node, ctx);
    if (appended) return appended;
    const shuffled = expandShuffleOfChoices(node, ctx);
    if (shuffled) return shuffled;
    const flattened = expandFlattenOfChoiceArrays(node, ctx);
    if (flattened) return flattened;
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
  body: QuestraExpressionNode,
  filter: QuestraExpressionNode | undefined,
  iterName: string,
): ExpandChoiceSourceResult {
  if (!finite || body.t !== "obj") {
    return {
      kind: "unsupported",
      reason: "mapped choice source must be finite and return a Choice object",
    };
  }
  const choices: Choice[] = [];
  for (const source of finite.choices) {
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
    if (mapped.showIf)
      mapped.showIf = mergeShowIf(source.showIf, mapped.showIf);
    else mapped.showIf = source.showIf;
    if (predicate && folded !== true) {
      mapped.showIf = mergeShowIf(mapped.showIf, renderExpression(predicate));
    }
    choices.push(mapped);
  }
  return { kind: "static", choices };
}

function foldLiteralConditions(
  node: QuestraExpressionNode,
): QuestraExpressionNode {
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

/** Append one authored choice to a finite list without losing its visibility predicates. */
function expandAppendChoice(
  node: Extract<QuestraExpressionNode, { t: "call" }>,
  ctx: ChoiceSourceRegistry,
): ExpandChoiceSourceResult | null {
  if (node.callee.t !== "ident" || node.callee.name !== "append") return null;
  if (node.args.length !== 2) return null;
  const source = expandExpressionNode(node.args[0]!, ctx);
  const choice = choiceFromObjectLiteral(node.args[1]!);
  if (source.kind !== "static" || !choice) {
    return {
      kind: "unsupported",
      reason:
        "append() requires a finite choice source and one literal choice object",
    };
  }
  return { kind: "static", choices: [...source.choices, choice] };
}

/**
 * `shuffle(<finite choice array>)` — expand the argument; call-site order
 * randomization is tracked by {@link expandLoopSource} via `randomizeOrder`.
 */
function expandShuffleOfChoices(
  node: Extract<QuestraExpressionNode, { t: "call" }>,
  ctx: ChoiceSourceRegistry,
): ExpandChoiceSourceResult | null {
  if (node.callee.t !== "ident" || node.callee.name !== "shuffle") return null;
  if (node.args.length !== 1) return null;
  return expandExpressionNode(node.args[0]!, ctx);
}

/**
 * `flatten([[for c in Q.selected : c if …], [{ value, label }, …]])` — concatenate
 * finite choice arrays into one exhaustive export list.
 *
 * Only the single-argument array form is handled here. `flatten(sample.assigned)`
 * is resolved earlier via {@link resolveSampleFlattenBinding}.
 */
function expandFlattenOfChoiceArrays(
  node: Extract<QuestraExpressionNode, { t: "call" }>,
  ctx: ChoiceSourceRegistry,
): ExpandChoiceSourceResult | null {
  if (node.callee.t !== "ident" || node.callee.name !== "flatten") return null;
  if (node.args.length !== 1 || node.args[0]!.t !== "arr") return null;

  const out: Choice[] = [];
  for (const item of node.args[0]!.items) {
    const expanded = expandExpressionNode(item, ctx);
    if (expanded.kind !== "static") {
      return {
        kind: "unsupported",
        reason:
          "flatten() argument items do not all resolve to finite known choice sources",
      };
    }
    out.push(...expanded.choices);
  }
  return { kind: "static", choices: out };
}

/**
 * `except(Q.selected, 99)` / `except(Q.selected, [9, 10])` — drop choices
 * whose `.value` is in the exclude set. Mirrors the runtime `except` builtin
 * for Choice arrays.
 */
function expandExceptChoices(
  node: Extract<QuestraExpressionNode, { t: "call" }>,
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
    choices: source.choices.filter(
      (choice) => !excluded.has(choiceValueKey(choice.value)),
    ),
  };
}

function choicesFromLiteralArray(
  node: Extract<QuestraExpressionNode, { t: "arr" }>,
): Choice[] | null {
  const choices: Choice[] = [];
  for (const item of node.items) {
    const expanded = choicesFromArrayItem(item);
    if (!expanded) return null;
    choices.push(...expanded);
  }
  return choices;
}

function choicesFromArrayItem(node: QuestraExpressionNode): Choice[] | null {
  const literal = choiceFromObjectLiteral(node);
  if (literal) return [literal];
  if (node.t !== "cond") return null;
  const yes = choicesFromArrayItem(node.cons);
  const no = choicesFromArrayItem(node.alt);
  if (!yes || !no) return null;
  const gate = renderExpression(node.test);
  return [
    ...yes.map((choice) => ({
      ...choice,
      showIf: mergeShowIf(choice.showIf, `(${gate})`),
    })),
    ...no.map((choice) => ({
      ...choice,
      showIf: mergeShowIf(choice.showIf, `!(${gate})`),
    })),
  ];
}

function choiceFromObjectLiteral(node: QuestraExpressionNode): Choice | null {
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

  const lockPosition = literalTrueFlag(entries.get("lockPosition"));
  if (lockPosition) choice.lockPosition = true;
  const locked = literalTrueFlag(entries.get("locked"));
  if (locked) choice.locked = true;
  const exclusive = literalTrueFlag(entries.get("exclusive"));
  if (exclusive) choice.exclusive = true;

  const groupNode = entries.get("group");
  if (groupNode?.t === "lit" && typeof groupNode.v === "string") {
    choice.group = groupNode.v;
  }
  const groupLabelNode = entries.get("groupLabel");
  if (groupLabelNode?.t === "lit" && typeof groupLabelNode.v === "string") {
    choice.groupLabel = groupLabelNode.v;
  }

  const showIfNode = entries.get("showIf");
  if (showIfNode) {
    // Allow either a string lit or a bare expression node.
    choice.showIf =
      showIfNode.t === "lit" && typeof showIfNode.v === "string"
        ? showIfNode.v
        : renderExpression(showIfNode);
  }

  const otherSpecify = otherSpecifyFromLiteral(entries.get("otherSpecify"));
  if (otherSpecify !== undefined) choice.otherSpecify = otherSpecify;

  const terminate = terminateFromLiteral(entries.get("terminate"));
  if (terminate !== undefined) choice.terminate = terminate;

  return choice;
}

function literalTrueFlag(node: QuestraExpressionNode | undefined): boolean {
  return node?.t === "lit" && node.v === true;
}

/** `otherSpecify = true` → `{}`; `otherSpecify = { prompt = "…" }` → object. */
function otherSpecifyFromLiteral(
  node: QuestraExpressionNode | undefined,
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

/**
 * `terminate = "TermX"` → `{ code: "TermX" }`;
 * `terminate = true` → `{}`;
 * `terminate = { code = "TermX" }` → object.
 */
function terminateFromLiteral(
  node: QuestraExpressionNode | undefined,
): Choice["terminate"] | undefined {
  if (!node) return undefined;
  if (node.t === "lit") {
    if (node.v === true) return {};
    if (typeof node.v === "string") return { code: node.v };
    return undefined;
  }
  if (node.t !== "obj") return undefined;

  const entries = new Map(node.entries);
  const codeNode = entries.get("code");
  const messageNode = entries.get("message");
  const terminate: NonNullable<Choice["terminate"]> = {};
  if (codeNode?.t === "lit" && typeof codeNode.v === "string") {
    terminate.code = codeNode.v;
  }
  if (messageNode?.t === "lit" && typeof messageNode.v === "string") {
    terminate.message = messageNode.v;
  }
  return terminate;
}

/** Literal choice values from `99` or `[9, 10]`. */
function literalChoiceValues(node: QuestraExpressionNode): Set<string> | null {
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
  node: Extract<QuestraExpressionNode, { t: "cond" }>,
  ctx: ChoiceSourceRegistry,
): Choice[] | null {
  const out: Choice[] = [];
  const priorNegations: string[] = [];
  let cur: QuestraExpressionNode = node;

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
 * finite known source have each choice's `showIf` merged with the
 * conjunction of `guardParts`.
 */
function guardedBranchChoices(
  source: QuestraExpressionNode,
  ctx: ChoiceSourceRegistry,
  guardParts: string[],
): Choice[] | null {
  const expanded = expandExpressionNode(source, ctx);
  if (expanded.kind !== "static") return null;
  if (guardParts.length === 0) return expanded.choices;

  const guard = guardParts.join(" && ");
  return expanded.choices.map((choice) => ({
    ...choice,
    showIf: mergeShowIf(choice.showIf, guard),
  }));
}

function expandFilteredFiniteSource(
  finite: FiniteChoiceSource | null,
  filter: QuestraExpressionNode | undefined,
  iterName: string,
): ExpandChoiceSourceResult {
  if (!finite) {
    return {
      kind: "unsupported",
      reason: "filter source does not resolve to a finite known choice source",
    };
  }

  if (filter === undefined) {
    return {
      kind: "static",
      choices: finite.choices,
      ...(finite.sourceOrder ? { sourceOrder: finite.sourceOrder } : {}),
    };
  }

  const choices: Choice[] = [];
  for (const choice of finite.choices) {
    const substituted = substituteIterator(
      filter,
      iterName,
      choice,
      finite.scalarValues,
    );
    const folded = tryFoldBoolean(substituted);
    if (folded === false) continue;
    if (folded === true) {
      choices.push(choice);
      continue;
    }
    choices.push({
      ...choice,
      showIf: mergeShowIf(choice.showIf, renderExpression(substituted)),
    });
  }
  return {
    kind: "static",
    choices,
    ...(finite.sourceOrder ? { sourceOrder: finite.sourceOrder } : {}),
  };
}

/**
 * Constant-fold simple boolean expressions after iterator substitution so
 * compile-time filters like `c.value != 11` or `!contains([99], c.value)` can
 * drop (or keep) choices rather than emitting dead `showIf` predicates.
 */
function tryFoldBoolean(node: QuestraExpressionNode): boolean | undefined {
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
  node: Extract<QuestraExpressionNode, { t: "call" }>,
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
  choices: Choice[];
  sourceOrder?: { sourceName: Identifier };
  /** The iterator yields primitive values rather than Choice objects. */
  scalarValues?: boolean;
};

/** String/number literal values (including negative numbers), or null otherwise. */
function literalScalarValues(
  items: readonly QuestraExpressionNode[],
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
  node: Extract<QuestraExpressionNode, { t: "arr" }>,
): FiniteChoiceSource | null {
  const values = literalScalarValues(node.items);
  return values
    ? {
        scalarValues: true,
        choices: values.map((value) => ({ value, label: String(value) })),
      }
    : null;
}

/** Resolve a Choice-array compute alias without recursing through cycles. */
function choicesFromArrayCompute(
  name: string,
  ctx: ChoiceSourceRegistry,
): FiniteChoiceSource | null {
  const compute = ctx.computes?.get(name);
  if (!compute || compute.type !== "array" || !("expression" in compute)) {
    return null;
  }
  const remainingComputes = new Map(ctx.computes);
  remainingComputes.delete(name);
  const expanded = expandExpressionChoiceSource(compute.expression, {
    ...ctx,
    computes: remainingComputes,
  });
  return expanded.kind === "static" ? { choices: expanded.choices } : null;
}

function finiteChoicesFromSource(
  node: QuestraExpressionNode,
  ctx: ChoiceSourceRegistry,
): FiniteChoiceSource | null {
  if (node.t === "ident") {
    const list = ctx.choiceLists.get(node.name);
    if (list) return { choices: list.choices };

    const compute = ctx.choiceComputes.get(node.name);
    if (compute) {
      const finite = choicesFromChoiceSource(compute.choices, ctx);
      if (!finite) return null;
      return {
        choices: finite.choices.map((choice) => ({
          ...choice,
          showIf: mergeShowIf(
            choice.showIf,
            computeSelectedShowIf(compute, choice),
          ),
        })),
      };
    }

    const input = ctx.choiceInputs.get(node.name);
    if (input) return choicesFromChoiceSource(input.choices, ctx);

    // Primitive/array computes (e.g. shuffle([{ value, label }, …]) aliases
    // used as forEach.over) — re-expand the stored expression.
    return choicesFromArrayCompute(node.name, ctx);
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
      const compute = ctx.choiceComputes.get(owner);
      if (compute) return choicesFromChoiceSource(compute.choices, ctx);
      const input = ctx.choiceInputs.get(owner);
      return input ? choicesFromChoiceSource(input.choices, ctx) : null;
    }
    case "selected":
      return selectedChoicesFromNamedSource(owner, ctx);
    case "value": {
      // Array computes over literal values are finite even when their filter
      // depends on respondent answers. Keep the actual membership as a row
      // visibility condition while expanding every possible value.
      const compute = ctx.computes?.get(owner);
      if (!compute || compute.type !== "array" || !("expression" in compute))
        return null;
      const parsed = parseExpression(compute.expression);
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
        return choicesFromArrayCompute(owner, ctx);
      }
      const values = literalScalarValues(list.source.items);
      if (!values) return null;
      return {
        scalarValues: true,
        choices: values.map((value) => ({
          value,
          label: String(value),
          showIf: `contains(${owner}.value, ${renderExpression(literalNode(value))})`,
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
  source: ChoiceSource,
  ctx: ChoiceSourceRegistry,
): FiniteChoiceSource | null {
  if (source.kind === "static") return { choices: source.choices };
  if (source.kind === "fromList") {
    const list = ctx.choiceLists.get(source.listName);
    if (!list) return null;
    if (source.filter === undefined) return { choices: list.choices };
    const expanded = expandFilteredFiniteSource(
      { choices: list.choices },
      parseFilterExpression(source.filter),
      "choice",
    );
    return expanded.kind === "static" ? { choices: expanded.choices } : null;
  }
  if (source.kind === "fromSelections") {
    const expanded = expandFromSelectionsChoiceSource(source, ctx);
    return expanded.kind === "static" ? { choices: expanded.choices } : null;
  }
  if (source.kind === "expression") {
    const expanded = expandExpressionChoiceSource(source.expression, ctx);
    return expanded.kind === "static" ? { choices: expanded.choices } : null;
  }
  return null;
}

function isIdentityBody(
  node: QuestraExpressionNode,
  iterName: string,
): boolean {
  return node.t === "ident" && node.name === iterName;
}

function parseFilterExpression(
  filter: string | undefined,
): QuestraExpressionNode | undefined {
  if (filter === undefined) return undefined;
  const parsed = parseExpression(filter);
  return parsed.ok ? parsed.node : undefined;
}

function substituteIterator(
  node: QuestraExpressionNode,
  iterName: string,
  choice: Choice,
  scalar = false,
): QuestraExpressionNode {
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

function choiceObjectNode(choice: Choice): QuestraExpressionNode {
  return {
    t: "obj",
    entries: [
      ["value", literalNode(choice.value)],
      ["label", literalNode(choice.label)],
    ],
  };
}

function literalNode(value: Choice["value"] | string): QuestraExpressionNode {
  return { t: "lit", v: value };
}

function renderExpression(node: QuestraExpressionNode): string {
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
      choices: finite.choices.map((choice) => ({
        ...choice,
        showIf: mergeShowIf(
          choice.showIf,
          selectedPredicate(input, choice.value),
        ),
      })),
    };
  }

  const compute = ctx.choiceComputes.get(sourceName);
  if (!compute) return null;
  const finite = choicesFromChoiceSource(compute.choices, ctx);
  if (!finite) return null;
  return {
    choices: finite.choices.map((choice) => ({
      ...choice,
      showIf: mergeShowIf(
        choice.showIf,
        computeSelectedShowIf(compute, choice),
      ),
    })),
  };
}

function selectedPredicate(
  input: ChoiceInputResource,
  value: Choice["value"],
): string {
  return input.kind === "oneOf"
    ? `${input.name}.value == ${JSON.stringify(value)}`
    : `contains(${input.name}, ${JSON.stringify(value)})`;
}

function computeSelectedShowIf(
  compute: ChoiceComputeResource,
  choice: Choice,
): string {
  // `.selected` on a choice-backed compute means "this bucket was punched
  // at runtime" — reference the compute binding itself, not the upstream
  // `when` predicates that drove the punch.
  return compute.type === "single"
    ? `${compute.name}.value == ${JSON.stringify(choice.value)}`
    : `contains(${compute.name}, ${JSON.stringify(choice.value)})`;
}

function mergeShowIf(existing: string | undefined, added: string): string {
  return existing ? `(${existing}) && (${added})` : added;
}
