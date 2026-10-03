/**
 * Context-aware equivalence rules.
 *
 * Optional `EquivalenceEnv` adds equivalences when callers can supply
 * context from the surrounding program:
 *
 *   - Definitional substitution    Substitute compute aliases with their
 *     source expressions during normalization. So when the golden defines
 *     `compute CNTMJR { expression: "Q1_NEW.length" }`, the comparator
 *     treats `CNTMJR.value < 2` (golden) and `Q1_NEW.length < 2` (candidate)
 *     as the same expression. Cycle-safe: each name can only be expanded
 *     once on any single substitution path.
 *   - Length lower-bound folding   When env says a `length(X)` call has a
 *     known minimum N, the comparator collapses `length(X) === N` onto
 *     `length(X) <= N`. This handles the survey-domain idiom where a
 *     required manyOf binding is guaranteed to have at least one
 *     selection, so `length(Q) === 1` and `length(Q) <= 1` are
 *     interchangeable.
 *   - Single-select `contains` collapse  For `oneOf` asks, `contains(Q, N)`
 *     and `Q === N` are the same predicate; the env lets us collapse them.
 *   - Multi-select `.value` expansion  For `manyOf` / `orderOf`, Qualtrics
 *     flow exports `Q.value == N` / `Q.value != N`; Questra uses
 *     `contains(Q, N)` / `!contains(Q, N)`. The env rewrites the former
 *     onto the latter so both idioms compare equal.
 *   - Single-select range expansion For `oneOf` asks with a known maximum
 *     choice value, `Q >= K` rewrites to `contains([K..max], Q)` so the
 *     bound form (model-side `Q.value >= 2`) and the OR-chain
 *     (golden-side `Q === 2 || Q === 3 || Q === 4 || Q === 5`) both
 *     land on the same canonical contains shape.
 *   - Anchor-chain expansion        `Qy.presented` rewrites to the parsed
 *     body of `Qy.when` when the env declares it.
 */
import { mapChildren, type Node } from "./parse.ts";
import { extractMatrixCellAccess, normalize } from "./normalize.ts";

/**
 * Optional environment for equivalence checking. All fields are populated
 * by the caller from the surrounding program; any may be omitted.
 *
 *   - `defs`: identifier → parsed-and-normalized substitution body. Used
 *     to fold compute aliases. So if the golden defines a compute
 *     `CNTMJR := Q1_NEW.length`, the env carries `{"CNTMJR": <node for
 *     Q1_NEW.length>}` and any reference to `CNTMJR` (or `CNTMJR.value`,
 *     after the value-sugar collapse) is replaced with that body during
 *     normalization. Substitution is recursive but cycle-safe — each
 *     identifier may be expanded at most once on any path.
 *   - `lengthLowerBounds`: identifier → minimum `length(X)` for that
 *     binding. So a required `manyOf` input `Q1` populates `{"Q1": 1}`,
 *     and the comparator collapses `length(Q1) === 1` onto
 *     `length(Q1) <= 1` because both denote "exactly 1 selection" once
 *     we know `length(Q1) >= 1` is invariant.
 *   - `singleSelectAsks`: names of bindings whose answer kind is `oneOf`
 *     — i.e. exactly one selection is bound. For these, the
 *     `contains(Q, N)` function call and the `Q.value === N` (or bare
 *     `=== N`) equality check are semantically equivalent. Multi-select
 *     bindings are deliberately NOT in this set — for `manyOf` the
 *     equivalence does not hold.
 *   - `singleSelectUpperBounds`: identifier → maximum integer choice
 *     value declared on the binding's choices. Lets the comparator
 *     expand `Q >= K` (single-select with codes 1..N) onto
 *     `contains([K..N], Q)`, the same canonical shape the OR-chain
 *     collapse produces for `Q === K || Q === K+1 || … || Q === N`.
 *     Only populated for bindings whose choice values are all integer
 *     literals — drift-resistant codes (string literals, computed
 *     values) leave the binding out of the bound map.
 *   - `anchorWhens`: anchor-chain map: for every named resource that
 *     carries a `when` gate, we record `name → parsed when body`. The
 *     comparator uses this map to expand the anchor-chain idiom —
 *     `Qy.presented` rewrites to the parsed body of `Qy.when`. Cycle
 *     protection at substitution time prevents `Qa.when = "Qb.presented"`,
 *     `Qb.when = "Qa.presented"` cycles from infinite-recursing.
 *   - `matrixPickOneMemberCode`: for `matrix` inputs whose `answer.kind`
 *     is `pickOne` with exactly one column choice, records the column code
 *     that denotes "selected / yes" on a row. The comparator folds
 *     Qualtrics `Q.row(k).value.length < 1` (empty row) onto
 *     `Q[k] !== <code>` — sound only when a answered row must carry that
 *     single column code.
 *   - `identAliases`: rewrite bare identifier names to a canonical name
 *     before other env passes (e.g. golden embedded field ↔ generated compute).
 */
export type EquivalenceEnv = {
  defs?: ReadonlyMap<string, Node>;
  lengthLowerBounds?: ReadonlyMap<string, number>;
  singleSelectAsks?: ReadonlySet<string>;
  singleSelectUpperBounds?: ReadonlyMap<string, number>;
  /** `manyOf` / `orderOf` bindings where `.value == N` means `contains(Q, N)`. */
  multiSelectAsks?: ReadonlySet<string>;
  anchorWhens?: ReadonlyMap<string, Node>;
  matrixPickOneMemberCode?: ReadonlyMap<string, number>;
  identAliases?: ReadonlyMap<string, string>;
};

/**
 * Run the structural `normalize` pass, then (if env is populated) apply
 * definitional substitution and length lower-bound folding, re-normalizing
 * after each step that may unlock further collapses.
 *
 * Substitution is split out into a separate pass — rather than being one of
 * the rules inside `normalize` — because it interacts with the `.value`
 * member-access sugar. Consider `CNTMJR.value`: we want the `.value` sugar
 * (which only fires when the member's `obj` is a bare ident) to collapse
 * first, exposing the bare `CNTMJR`, and only then substitute. If we
 * substituted inside `mapChildren`, `CNTMJR` (the member's obj) would be
 * replaced with its body before the `.value` rule could see the bare-ident
 * shape it requires, leading to nonsensical chains like `Q1_NEW.length.value`.
 */
export function normalizeWithEnv(node: Node, env: EquivalenceEnv): Node {
  let result = normalize(node);
  if (env.identAliases && env.identAliases.size > 0) {
    result = applyIdentAliases(result, env.identAliases);
    result = normalize(result);
  }
  if (env.defs && env.defs.size > 0) {
    result = substituteDefs(result, env.defs, new Set());
    // Substitutions can introduce member chains and integer comparisons that
    // unlock further structural collapses, so re-normalize once.
    result = normalize(result);
  }
  if (env.lengthLowerBounds && env.lengthLowerBounds.size > 0) {
    result = applyLengthLowerBoundFolding(result, env.lengthLowerBounds);
  }
  if (env.multiSelectAsks && env.multiSelectAsks.size > 0) {
    result = applyMultiSelectValueToContains(result, env.multiSelectAsks);
    result = normalize(result);
  }
  if (env.singleSelectAsks && env.singleSelectAsks.size > 0) {
    result = applySingleSelectContainsCollapse(result, env.singleSelectAsks);
    result = applySingleSelectDeMorganNegation(result, env.singleSelectAsks);
    // Collapsing `Q.contains(N)` to `Q === N` exposes new equality shapes
    // that may unlock further structural collapses (operand sorting,
    // OR-chain → range collapse). Re-normalize once.
    result = normalize(result);
  }
  if (
    env.singleSelectAsks &&
    env.singleSelectAsks.size > 0 &&
    env.singleSelectUpperBounds &&
    env.singleSelectUpperBounds.size > 0
  ) {
    result = applySingleSelectRangeExpansion(
      result,
      env.singleSelectAsks,
      env.singleSelectUpperBounds,
    );
    // Range expansion produces a `contains([K..N], Q)` call. Re-normalize
    // so the array literal is sorted, value-sugar fires, and (when the
    // expanded range happens to start at 1) the canonical `<=` rotation
    // takes over — same canonicalization path a model-side
    // `contains([1..N], Q.value)` already lands on.
    result = normalize(result);
  }
  if (env.matrixPickOneMemberCode && env.matrixPickOneMemberCode.size > 0) {
    result = applyMatrixPickOneRowEmptyFolding(
      result,
      env.matrixPickOneMemberCode,
    );
    result = normalize(result);
  }
  if (env.anchorWhens && env.anchorWhens.size > 0) {
    result = applyAnchorChainSubstitution(result, env.anchorWhens, new Set());
    // Anchor expansion may surface new `.contains` / `.value` shapes the
    // upstream rules already handled — re-run the structural normalize and
    // env-aware passes one more time so the freshly-substituted body lands
    // in the same canonical form as a verbatim predicate would.
    result = normalize(result);
    if (env.multiSelectAsks && env.multiSelectAsks.size > 0) {
      result = applyMultiSelectValueToContains(result, env.multiSelectAsks);
      result = normalize(result);
    }
    if (env.singleSelectAsks && env.singleSelectAsks.size > 0) {
      result = applySingleSelectContainsCollapse(result, env.singleSelectAsks);
      result = applySingleSelectDeMorganNegation(result, env.singleSelectAsks);
      result = normalize(result);
    }
    if (
      env.singleSelectAsks &&
      env.singleSelectAsks.size > 0 &&
      env.singleSelectUpperBounds &&
      env.singleSelectUpperBounds.size > 0
    ) {
      result = applySingleSelectRangeExpansion(
        result,
        env.singleSelectAsks,
        env.singleSelectUpperBounds,
      );
      result = normalize(result);
    }
  }
  return result;
}

/**
 * Replace bare `ident` nodes with their substitution body from `defs`, with
 * cycle protection via the `visited` set: an identifier may appear at most
 * once on any path from the root to a substituted body. So definitions
 * like `A := f(B)`, `B := f(A)` short-circuit at the first repeat rather
 * than infinite-recursing.
 *
 * This pass runs AFTER `normalize`, so the ident under consideration is
 * already in its canonical bare form (`.value` sugar has fired,
 * `.count` → `.length` has fired, etc.). Member access on the ident is
 * preserved structurally — `CNTMJR.length` would substitute the obj ident
 * `CNTMJR` with its body, and the resulting `body.length` re-normalizes
 * naturally if there is a downstream pass.
 */
/** Map identifier names to a canonical spelling (cycle-safe single hop per visit). */
function applyIdentAliases(
  node: Node,
  aliases: ReadonlyMap<string, string>,
): Node {
  if (node.t === "ident") {
    const target = aliases.get(node.name);
    if (target && target !== node.name) {
      return { t: "ident", name: target };
    }
  }
  if (node.t === "member" && !node.computed && node.obj.t === "ident") {
    const target = aliases.get(node.obj.name);
    if (target && target !== node.obj.name) {
      return {
        ...node,
        obj: { t: "ident", name: target },
      };
    }
  }
  return mapChildren(node, (n) => applyIdentAliases(n, aliases));
}

function substituteDefs(
  node: Node,
  defs: ReadonlyMap<string, Node>,
  visited: ReadonlySet<string>,
): Node {
  if (node.t === "ident" && !visited.has(node.name)) {
    const body = defs.get(node.name);
    if (body) {
      const next = new Set(visited);
      next.add(node.name);
      return substituteDefs(body, defs, next);
    }
  }
  return mapChildren(node, (n) => substituteDefs(n, defs, visited));
}

/**
 * Walk a normalized AST and rewrite `length(X) === N` → `length(X) <= N`
 * whenever the env declares a known minimum on `length(X)` that is at
 * least `N`. So a manyOf binding `Q1` with `min: 1` makes `length(Q1)
 * === 1` and `length(Q1) <= 1` interchangeable — both denote "exactly
 * one selection", the only distinction being whether the empty-array
 * case is reachable, which the env tells us it isn't.
 *
 * The rule is conservative on shape: it only fires when one side is
 * exactly `length(<ident>)` (no nested chains, no spread args).
 * Equality is already commutatively-sorted by `normalize`, so we accept
 * either operand order.
 */
/**
 * For single-column pickOne matrix rows, Qualtrics SelectedAnswerCount
 * (`length(Q[k]) < 1`) and model cell inequality (`Q[k] !== memberCode`)
 * denote the same predicate. Only fires when the env declares the matrix
 * has exactly one column (see `buildEnvFromProgram`).
 */
function applyMatrixPickOneRowEmptyFolding(
  node: Node,
  memberCodes: ReadonlyMap<string, number>,
): Node {
  function visit(n: Node): Node {
    const recursed = mapChildren(n, visit);
    if (recursed.t !== "bin") return recursed;
    const empty = extractLengthCellEmptyComparison(recursed);
    if (!empty) return recursed;
    const memberCode = memberCodes.get(empty.name);
    if (memberCode === undefined) return recursed;
    return {
      t: "bin",
      op: "!==",
      left: matrixCellNode(empty.name, empty.row),
      right: { t: "lit", v: memberCode },
    };
  }
  return visit(node);
}

function extractLengthCellEmptyComparison(
  node: Extract<Node, { t: "bin" }>,
): { name: string; row: number } | undefined {
  const intRhs = asIntLit(node.right);
  const intLhs = asIntLit(node.left);
  let lengthCall: Node | undefined;
  let threshold: number | undefined;

  if (intRhs !== undefined) {
    lengthCall = asLengthOf(node.left);
    threshold = intRhs;
  } else if (intLhs !== undefined) {
    lengthCall = asLengthOf(node.right);
    threshold = intLhs;
  } else {
    return undefined;
  }

  if (!lengthCall || threshold === undefined) return undefined;
  const cell = extractMatrixCellAccess(lengthCall.args[0]!);
  if (!cell) return undefined;

  const isEmpty =
    (node.op === "<" && threshold === 1) ||
    (node.op === "<=" && threshold === 0) ||
    (node.op === "===" && threshold === 0) ||
    (node.op === "==" && threshold === 0);
  if (!isEmpty) return undefined;
  return cell;
}

function asLengthOf(n: Node): Extract<Node, { t: "call" }> | undefined {
  if (n.t !== "call") return undefined;
  if (n.callee.t !== "ident" || n.callee.name !== "length") return undefined;
  if (n.args.length !== 1) return undefined;
  return n;
}

function matrixCellNode(name: string, row: number): Node {
  return {
    t: "member",
    obj: { t: "ident", name },
    prop: String(row),
    computed: true,
  };
}

function applyLengthLowerBoundFolding(
  node: Node,
  lowerBounds: ReadonlyMap<string, number>,
): Node {
  function visit(n: Node): Node {
    const recursed = mapChildren(n, visit);
    if (recursed.t !== "bin" || recursed.op !== "===") return recursed;
    const sides = extractLengthIntEqSides(recursed);
    if (!sides) return recursed;
    const min = lowerBounds.get(sides.identName);
    if (min === undefined || min < sides.lit) return recursed;
    return {
      t: "bin",
      op: "<=",
      left: sides.lengthCall,
      right: { t: "lit", v: sides.lit },
    };
  }
  return visit(node);
}

/**
 * Walk a normalized AST and rewrite `<ident>.presented` → the parsed body
 * of that identifier's `when` gate, when the env's `anchorWhens` map
 * carries an entry. This expands the anchor-chain idiom — the prompts'
 * explicitly-taught downstream-gate shape — onto the same canonical full
 * predicate that the QSF/Decipher importers produce on every gated
 * resource.
 *
 * Cycle protection: each anchor name may be expanded at most once on any
 * path from the root. Mutual or self-referential anchor chains
 * short-circuit at the first repeat, leaving the unexpanded `.presented`
 * shape in place rather than infinite-recursing.
 *
 * The rule is conservative on shape: it only fires for non-computed
 * `.presented` member access on a bare ident (`Q22.presented`). Nested
 * chains (`Q22.selected.presented`), computed access (`Q22['presented']`),
 * and anchors not present in the env are left intact.
 */
function applyAnchorChainSubstitution(
  node: Node,
  anchorWhens: ReadonlyMap<string, Node>,
  visited: ReadonlySet<string>,
): Node {
  if (
    node.t === "member" &&
    !node.computed &&
    node.prop === "presented" &&
    node.obj.t === "ident" &&
    !visited.has(node.obj.name)
  ) {
    const body = anchorWhens.get(node.obj.name);
    if (body) {
      const next = new Set(visited);
      next.add(node.obj.name);
      return applyAnchorChainSubstitution(body, anchorWhens, next);
    }
  }
  return mapChildren(node, (n) =>
    applyAnchorChainSubstitution(n, anchorWhens, visited),
  );
}

/**
 * Walk a normalized AST and rewrite `contains(<ident>, <lit>)` →
 * `<ident> === <lit>` whenever the env declares the binding to be a
 * single-select. This collapses the two idioms `contains(Q14, 1)`
 * (golden-side, the prompts' canonical form) and `Q14.value === 1`
 * (post-`.value`-sugar: `Q14 === 1`) onto a single canonical equality —
 * the same predicate when `Q14` is a `oneOf` input.
 *
 * The rule is conservative on shape: it only fires when the call is
 * exactly `contains(<ident>, <expr>)` with two positional arguments. Any
 * other shape is left intact.
 */
/**
 * For `manyOf` / `orderOf`, rewrite scalar member comparisons onto
 * `contains` / `!contains`. Qualtrics flow logic often exports
 * `Q.value == N` even though the binding is multi-select; Questra
 * programs use `contains(Q, N)`.
 */
function applyMultiSelectValueToContains(
  node: Node,
  multiSelect: ReadonlySet<string>,
): Node {
  function bindingName(n: Node): string | undefined {
    if (n.t === "ident") return n.name;
    if (
      n.t === "member" &&
      !n.computed &&
      n.prop === "value" &&
      n.obj.t === "ident"
    ) {
      return n.obj.name;
    }
    return undefined;
  }

  function visit(n: Node): Node {
    const recursed = mapChildren(n, visit);
    if (recursed.t !== "bin") return recursed;
    if (
      recursed.op !== "===" &&
      recursed.op !== "!==" &&
      recursed.op !== "==" &&
      recursed.op !== "!="
    ) {
      return recursed;
    }

    let name = bindingName(recursed.left);
    let value = recursed.right;
    let op = recursed.op;
    if (!name) {
      name = bindingName(recursed.right);
      value = recursed.left;
      if (name) {
        op =
          op === "=="
            ? "=="
            : op === "!="
              ? "!="
              : op === "==="
                ? "==="
                : "!==";
      }
    }
    if (!name || !multiSelect.has(name)) return recursed;

    const containsCall: Node = {
      t: "call",
      callee: { t: "ident", name: "contains" },
      args: [{ t: "ident", name }, value],
    };
    if (op === "===" || op === "==") return containsCall;
    return { t: "unary", op: "!", arg: containsCall };
  }

  return visit(node);
}

/**
 * Qualtrics skip-logic reverse import uses `!(Q.value == x)` while program
 * REM and forward import prefer `Q.value != x` for single-select bindings.
 */
function applySingleSelectDeMorganNegation(
  node: Node,
  singleSelect: ReadonlySet<string>,
): Node {
  function bindingName(n: Node): string | undefined {
    if (n.t === "ident") return n.name;
    if (
      n.t === "member" &&
      !n.computed &&
      n.prop === "value" &&
      n.obj.t === "ident"
    ) {
      return n.obj.name;
    }
    return undefined;
  }

  function visit(n: Node): Node {
    const recursed = mapChildren(n, visit);
    if (recursed.t !== "unary" || recursed.op !== "!") return recursed;
    const inner = recursed.arg;
    if (inner.t !== "bin") return recursed;
    if (inner.op !== "===" && inner.op !== "==") return recursed;
    const name = bindingName(inner.left);
    if (!name || !singleSelect.has(name)) return recursed;
    return {
      t: "bin",
      op: "!=",
      left: inner.left,
      right: inner.right,
    };
  }

  return visit(node);
}

function applySingleSelectContainsCollapse(
  node: Node,
  singleSelect: ReadonlySet<string>,
): Node {
  function visit(n: Node): Node {
    const recursed = mapChildren(n, visit);
    if (recursed.t !== "call") return recursed;
    if (recursed.args.length !== 2) return recursed;
    if (recursed.callee.t !== "ident" || recursed.callee.name !== "contains") {
      return recursed;
    }
    const target = recursed.args[0]!;
    if (target.t !== "ident") return recursed;
    if (!singleSelect.has(target.name)) return recursed;
    const arg = recursed.args[1]!;
    return {
      t: "bin",
      op: "===",
      left: target,
      right: arg,
    };
  }
  return visit(node);
}

/**
 * Walk a normalized AST and rewrite `<ident> >= K` → `contains([K..max],
 * <ident>)` whenever `<ident>` is a single-select binding with a known
 * maximum choice value. The expanded contains form meets the OR-chain
 * collapse target — `<ident> === K || <ident> === K+1 || … || <ident>
 * === max` (which canonicalizes to `contains([K..max], <ident>)` via
 * `tryCollapseChainToRange`'s non-1-anchored branch) — so the bound
 * idiom and the OR-chain idiom diff-equal.
 *
 * Conservative on shape:
 *   - Only fires for `<ident> >= <int-lit>`. After structural normalize
 *     the ident-shape side sits on the left; `>` against an int-lit is
 *     already rotated to `>=`. Comparators against non-integer literals
 *     are not survey codes, so we leave them.
 *   - Requires `K >= 1` and `K <= max`. `Q >= 1` is "any answer" and
 *     expands to `contains([1..max], Q)`, which the structural normalize
 *     re-collapses to `Q <= max` (1-anchored canonical) — the same form
 *     a model-side `contains([1..max], Q.value)` lands on.
 *   - Requires the resulting range to have ≥ 2 elements. A single-element
 *     range collapses back to `Q === K` via the structural pass; it adds
 *     no canonical-form benefit, and the cost (more boxed nodes per
 *     normalize) is wasted.
 *
 * No `<= K` rewrite — that direction is already canonical: `Q <= K` is
 * what the 1-anchored OR-chain rule produces, and what
 * `tryCollapseContainsRangeToBin` produces for `contains([1..K], Q)`.
 * Both sides of the diff already meet there without env-side help.
 */
function applySingleSelectRangeExpansion(
  node: Node,
  singleSelect: ReadonlySet<string>,
  upperBounds: ReadonlyMap<string, number>,
): Node {
  function visit(n: Node): Node {
    const recursed = mapChildren(n, visit);
    if (recursed.t !== "bin" || recursed.op !== ">=") return recursed;
    if (recursed.left.t !== "ident") return recursed;
    const name = recursed.left.name;
    if (!singleSelect.has(name)) return recursed;
    const max = upperBounds.get(name);
    if (max === undefined) return recursed;
    const k = asIntLit(recursed.right);
    if (k === undefined) return recursed;
    if (k < 1 || k > max) return recursed;
    if (max - k + 1 < 2) return recursed;
    const items: Node[] = [];
    for (let v = k; v <= max; v++) items.push({ t: "lit", v });
    return {
      t: "call",
      callee: { t: "ident", name: "contains" },
      args: [{ t: "arr", items }, recursed.left],
    };
  }
  return visit(node);
}

/**
 * For an equality `bin` on `length(<ident>)` and an integer literal (in
 * either order), return the structural pieces needed to rewrite.
 * Returns undefined for non-matching shapes (e.g. `length(Q.selected)`,
 * floats) so the caller can leave the node alone.
 */
function extractLengthIntEqSides(
  node: Extract<Node, { t: "bin" }>,
): { identName: string; lengthCall: Node; lit: number } | undefined {
  function asLengthOfIdent(n: Node): { name: string } | undefined {
    if (n.t !== "call") return undefined;
    if (n.callee.t !== "ident" || n.callee.name !== "length") return undefined;
    if (n.args.length !== 1) return undefined;
    const a = n.args[0]!;
    if (a.t !== "ident") return undefined;
    return { name: a.name };
  }
  const lit = asIntLit(node.right);
  const lit2 = asIntLit(node.left);
  if (lit !== undefined) {
    const id = asLengthOfIdent(node.left);
    if (id) return { identName: id.name, lengthCall: node.left, lit };
  }
  if (lit2 !== undefined) {
    const id = asLengthOfIdent(node.right);
    if (id) return { identName: id.name, lengthCall: node.right, lit: lit2 };
  }
  return undefined;
}

function asIntLit(n: Node): number | undefined {
  if (n.t !== "lit") return undefined;
  if (typeof n.v !== "number") return undefined;
  if (!Number.isInteger(n.v)) return undefined;
  return n.v;
}
