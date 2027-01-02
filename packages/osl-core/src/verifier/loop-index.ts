/**
 * Loop indexes — a pass of a `forEach` read by index, `<loop>[i]`.
 *
 * Bad index access is an error, not a null:
 *
 *   - An index that can fall outside the list of passes is an error unless it
 *     is guarded. A literal index into a loop whose length is known (a literal
 *     list, a `choiceList`'s or a literal question's choices, or `shuffle` of
 *     one) is checked outright.
 *   - Inside a loop's body, reading the answers of a pass that may be later
 *     than the current one is an error: they can have no value yet. A later
 *     pass's `item` and `index` are known once the loop starts.
 *
 * An index is a whole-number literal, `<loop>.index` (the current pass, inside
 * the body), or `<loop>.index` plus or minus a whole-number literal (inside
 * the body). Anything else is an error.
 *
 * The guards recognised are comparisons with whole-number literals, each a
 * conjunct to the left of the read in an `&&` chain, the test of a `? :`
 * whose first branch holds the read, or a top-level conjunct of the element's
 * own `when`:
 *
 *   - `length(L) > n` or `length(L) >= n`: at least that many passes;
 *   - `L.index > n` or `L.index >= n`: the current pass is at least that far
 *     in (so every earlier pass exists and has been answered);
 *   - `L.index + k < length(L)` or `L.index < length(L) - k`: at least `k`
 *     passes follow the current one.
 *
 * Each comparison may also be written the other way round (`n < L.index`).
 */
import { parseExpression, type Node } from "../expressions/index.ts";
import { withTextSlots } from "../expressions/text-slots.ts";
import {
  expandLoopSource,
  type LoopExpansionRegistry,
} from "../loop-source-expansion.ts";
import type { Finding, Resource, Scope } from "../resources/index.ts";
import { scopeLookupKind } from "./scope.ts";

type Facts = {
  /** Least value `L.index` is known to have. */
  indexAtLeast: Map<string, number>;
  /** Least number of passes `L` is known to have. */
  lengthAtLeast: Map<string, number>;
  /** Least number of passes known to follow the current one. */
  passesAfter: Map<string, number>;
};

const NO_FACTS: Facts = {
  indexAtLeast: new Map(),
  lengthAtLeast: new Map(),
  passesAfter: new Map(),
};

/**
 * `expr` is the source of an expression, or the template of a whole text,
 * whose `%{if …}` conditions guard what stands between their directives.
 */
export function checkLoopIndexes(
  expr: string | Node,
  path: string,
  scope: Scope,
  findings: Finding[],
  locals: ReadonlySet<string> = new Set(),
): void {
  const parsed =
    typeof expr === "string"
      ? parseExpression(expr, { preserveComputedKeys: true })
      : { ok: true as const, node: expr };
  if (!parsed.ok) return;
  // Text within the expression reads what its slots read.
  const node = withTextSlots(parsed.node);
  const enclosing = scope.enclosingLoops ?? new Set<string>();
  const seen = new Set<string>();
  const report = (reason: string): void => {
    if (seen.has(reason)) return;
    seen.add(reason);
    findings.push({ path, level: "low", reason });
  };

  const isLoop = (name: string, shadowed: ReadonlySet<string>): boolean =>
    !shadowed.has(name) &&
    !locals.has(name) &&
    scopeLookupKind(scope, name) === "forEach";

  let initial = NO_FACTS;
  if (scope.elementWhen !== undefined && scope.elementWhen !== expr) {
    const when = parseExpression(scope.elementWhen, {
      preserveComputedKeys: true,
    });
    if (when.ok) initial = withFacts(NO_FACTS, when.node, new Set());
  }

  const check = (
    access: Extract<Node, { t: "member" }>,
    loop: string,
    facts: Facts,
    next: string | undefined,
  ): void => {
    const inside = enclosing.has(loop);
    const readsAnswers = next !== "item" && next !== "index";
    const key = access.computedKey;
    const literal = key ? wholeNumber(key) : undefined;
    if (literal !== undefined) {
      if (literal < 0) {
        report(
          `\`${loop}[${literal}]\` is out of range: a pass is read from index 0`,
        );
        return;
      }
      const length = knownLength(loop, scope);
      if (length !== undefined && literal >= length) {
        report(
          `\`${loop}[${literal}]\` is out of range: forEach "${loop}" has ${length} pass${length === 1 ? "" : "es"} (indexes 0 to ${length - 1})`,
        );
        return;
      }
      // Inside the body, a pass the current one has passed exists and has
      // its answers.
      const reached = inside && (facts.indexAtLeast.get(loop) ?? 0) > literal;
      if (inside && readsAnswers && !reached) {
        report(
          `\`${loop}[${literal}]\` reads answers inside the body of forEach "${loop}", where pass ${literal} may come after the current one and have no answers yet; ${guard(`${loop}.index > ${literal}`)}`,
        );
        return;
      }
      if (
        length === undefined &&
        !reached &&
        (facts.lengthAtLeast.get(loop) ?? 0) <= literal
      )
        report(
          `\`${loop}[${literal}]\` can fall outside the list of passes; ${guard(`length(${loop}) > ${literal}`)}`,
        );
      return;
    }
    const offset = key ? indexOffset(key, loop) : undefined;
    if (offset === undefined) {
      report(
        `the index into forEach "${loop}" must be a whole number, \`${loop}.index\`, or \`${loop}.index\` plus or minus a whole number`,
      );
      return;
    }
    // Outside the body, `<loop>.index` itself is reported by the scope check.
    if (!inside || offset === 0) return;
    if (offset < 0) {
      const back = -offset;
      if ((facts.indexAtLeast.get(loop) ?? 0) < back)
        report(
          `\`${loop}[${loop}.index - ${back}]\` can fall outside the list of passes on the first pass${back === 1 ? "" : "es"}; ${guard(back === 1 ? `${loop}.index > 0` : `${loop}.index >= ${back}`)}`,
        );
      return;
    }
    if (readsAnswers) {
      report(
        `\`${loop}[${loop}.index + ${offset}]\` reads the answers of a later pass, which can have no value inside the body of forEach "${loop}"; only its \`item\` and \`index\` can be read`,
      );
      return;
    }
    if ((facts.passesAfter.get(loop) ?? 0) < offset)
      report(
        `\`${loop}[${loop}.index + ${offset}]\` can fall outside the list of passes on the last pass${offset === 1 ? "" : "es"}; ${guard(`${loop}.index + ${offset} < length(${loop})`)}`,
      );
  };

  const visit = (
    n: Node,
    facts: Facts,
    shadowed: ReadonlySet<string>,
  ): void => {
    const loopOf = (m: Node): string | undefined =>
      m.t === "member" &&
      m.computed &&
      m.obj.t === "ident" &&
      isLoop(m.obj.name, shadowed)
        ? m.obj.name
        : undefined;
    const children = (...nodes: Array<Node | undefined>) => {
      for (const child of nodes) if (child) visit(child, facts, shadowed);
    };
    switch (n.t) {
      case "member": {
        const direct = loopOf(n);
        if (direct !== undefined && n.t === "member") {
          check(n, direct, facts, undefined);
          children(n.computedKey);
          return;
        }
        if (!n.computed && n.obj.t === "member") {
          const via = loopOf(n.obj);
          if (via !== undefined) {
            check(n.obj, via, facts, n.prop);
            children(n.obj.computedKey);
            return;
          }
        }
        children(n.obj, n.computedKey);
        return;
      }
      case "log": {
        if (n.op === "||") {
          children(...n.children);
          return;
        }
        let known = facts;
        for (const conjunct of conjuncts(n)) {
          visit(conjunct, known, shadowed);
          known = withFacts(known, conjunct, shadowed);
        }
        return;
      }
      case "cond":
        children(n.test, n.alt);
        visit(n.cons, withFacts(facts, n.test, shadowed), shadowed);
        return;
      case "call":
        children(n.callee, ...n.args);
        return;
      case "unary":
        children(n.arg);
        return;
      case "bin":
        children(n.left, n.right);
        return;
      case "arr":
        children(...n.items);
        return;
      case "obj":
        children(...n.entries.map(([, value]) => value));
        return;
      case "arrow":
        visit(n.body, facts, new Set([...shadowed, ...n.params]));
        return;
      case "listFor":
      case "objectFor": {
        children(n.source);
        const inner = new Set([
          ...shadowed,
          n.valueVar,
          ...(n.keyVar ? [n.keyVar] : []),
        ]);
        const parts =
          n.t === "listFor" ? [n.body, n.filter] : [n.keyExpr, n.valueExpr];
        if (n.t === "objectFor") parts.push(n.filter);
        for (const part of parts) if (part) visit(part, facts, inner);
        return;
      }
      case "tpl":
        children(...n.exprs);
        return;
      default:
        return;
    }
  };
  visit(node, initial, new Set());
}

/**
 * The guard to write: a conditional chooses a value, and `&&` joins it to
 * another condition.
 */
function guard(test: string): string {
  return `guard it with \`${test}\`, as \`${test} ? … : null\` for a value or \`${test} && …\` in a condition`;
}

/** The top-level operands of an `&&` chain, left to right. */
function conjuncts(n: Node): Node[] {
  return n.t === "log" && n.op === "&&" ? n.children.flatMap(conjuncts) : [n];
}

/** `facts` extended with the guards among the top-level conjuncts of `n`. */
function withFacts(
  facts: Facts,
  n: Node,
  shadowed: ReadonlySet<string>,
): Facts {
  const next: Facts = {
    indexAtLeast: new Map(facts.indexAtLeast),
    lengthAtLeast: new Map(facts.lengthAtLeast),
    passesAfter: new Map(facts.passesAfter),
  };
  const raise = (map: Map<string, number>, loop: string, value: number) =>
    map.set(loop, Math.max(map.get(loop) ?? 0, value));
  for (const conjunct of conjuncts(n)) {
    if (conjunct.t !== "bin") continue;
    // Read `a < b` as `b > a`, so only `>` and `>=` remain.
    const [big, op, small] =
      conjunct.op === "<" || conjunct.op === "<="
        ? [conjunct.right, conjunct.op === "<" ? ">" : ">=", conjunct.left]
        : [conjunct.left, conjunct.op, conjunct.right];
    if (op !== ">" && op !== ">=") continue;
    const bound = wholeNumber(small);
    const strict = op === ">" ? 1 : 0;
    if (bound !== undefined) {
      const index = indexOf(big, shadowed);
      if (index !== undefined) raise(next.indexAtLeast, index, bound + strict);
      const length = lengthOf(big, shadowed);
      if (length !== undefined)
        raise(next.lengthAtLeast, length, bound + strict);
      continue;
    }
    // `length(L) > L.index + k`, `length(L) - k > L.index`.
    if (op !== ">") continue;
    const length =
      lengthOf(big, shadowed) ??
      (big.t === "bin" && big.op === "-" && wholeNumber(big.right) !== undefined
        ? lengthOf(big.left, shadowed)
        : undefined);
    if (length === undefined) continue;
    const reduced =
      big.t === "bin" && big.op === "-" ? (wholeNumber(big.right) ?? 0) : 0;
    const offset =
      indexOf(small, shadowed) === length ? 0 : indexOffset(small, length);
    if (offset === undefined || offset < 0) continue;
    if (offset + reduced > 0) raise(next.passesAfter, length, offset + reduced);
  }
  return next;
}

/** The loop `n` reads the index of, as `L.index`. */
function indexOf(n: Node, shadowed: ReadonlySet<string>): string | undefined {
  return n.t === "member" &&
    !n.computed &&
    n.prop === "index" &&
    n.obj.t === "ident" &&
    !shadowed.has(n.obj.name)
    ? n.obj.name
    : undefined;
}

/** The loop `n` counts, as `length(L)`. */
function lengthOf(n: Node, shadowed: ReadonlySet<string>): string | undefined {
  return n.t === "call" &&
    n.callee.t === "ident" &&
    n.callee.name === "length" &&
    n.args.length === 1 &&
    n.args[0]!.t === "ident" &&
    !shadowed.has(n.args[0]!.name)
    ? n.args[0]!.name
    : undefined;
}

/** `k` for `L.index`, `L.index + k` or `L.index - k` (k a whole number). */
function indexOffset(n: Node, loop: string): number | undefined {
  if (indexOf(n, new Set()) === loop) return 0;
  if (n.t !== "bin" || (n.op !== "+" && n.op !== "-")) return undefined;
  if (indexOf(n.left, new Set()) !== loop) return undefined;
  const k = wholeNumber(n.right);
  if (k === undefined) return undefined;
  return n.op === "+" ? k : -k;
}

function wholeNumber(n: Node): number | undefined {
  if (n.t === "lit" && typeof n.v === "number" && Number.isInteger(n.v))
    return n.v;
  if (
    n.t === "unary" &&
    n.op === "-" &&
    n.arg.t === "lit" &&
    typeof n.arg.v === "number" &&
    Number.isInteger(n.arg.v)
  )
    return -n.arg.v;
  return undefined;
}

/**
 * The number of passes of a loop whose `over` is a fixed list: a literal
 * list, the choices of a `choiceList` or of a literal question, or `shuffle`
 * of one. `undefined` when the length depends on answers or data.
 */
function knownLength(loop: string, scope: Scope): number | undefined {
  const resources = scope.resourceScopes?.resources;
  const resource = resources?.get(loop);
  if (resource?.kind !== "forEach" || !resources) return undefined;
  const parsed = parseExpression(resource.over);
  if (!parsed.ok) return undefined;
  const list =
    parsed.node.t === "call" &&
    parsed.node.callee.t === "ident" &&
    parsed.node.callee.name === "shuffle" &&
    parsed.node.args.length === 1
      ? parsed.node.args[0]!
      : parsed.node;
  if (list.t === "arr") return list.items.length;
  const expansion = expandLoopSource(
    resource.over,
    resource.name,
    registryOf(resources),
  );
  return expansion.kind === "finite-slots" &&
    expansion.slots.every((slot) => slot.when === undefined)
    ? expansion.slots.length
    : undefined;
}

function registryOf(
  resources: ReadonlyMap<string, Resource>,
): LoopExpansionRegistry {
  const all = [...resources.values()];
  const byKind = <K extends Resource["kind"]>(...kinds: K[]) =>
    new Map(
      all
        .filter((r): r is Extract<Resource, { kind: K }> =>
          (kinds as string[]).includes(r.kind),
        )
        .map((r) => [r.name, r]),
    );
  const vars = byKind("var");
  return {
    choiceLists: byKind("choiceList"),
    choiceInputs: byKind("radio", "checkbox", "rank"),
    choiceVars: new Map(
      [...vars].flatMap(([name, r]) =>
        r.choices === undefined ? [] : [[name, { ...r, choices: r.choices }]],
      ),
    ),
    grids: byKind("radioGrid", "checkboxGrid", "numberGrid", "textGrid"),
    picks: byKind("pick"),
    varResources: vars,
  };
}
