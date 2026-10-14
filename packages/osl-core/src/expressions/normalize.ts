/**
 * Structural normalization rules for expression equivalence.
 *
 * The rules implemented here are purely syntactic — they do NOT consult
 * any program context. Context-aware normalization (definitional
 * substitution, length lower-bound folding, anchor-chain expansion,
 * single-select `contains` collapse) lives in `./env.ts`.
 *
 * Each rule has a JSDoc paragraph explaining its rationale; they are
 * applied bottom-up via `mapChildren(normalize)`.
 */
import { type Node, mapChildren, renameIdent } from "./parse.ts";
import { serialize } from "./serialize.ts";

/**
 * Identifier shape (mirrors AST IdentifierSchema regex). A string literal
 * whose value matches this shape is interpreted as an equivalent bareword
 * identifier — that is how choice values are referenced.
 */
const IDENT_RE = /^[A-Za-z][A-Za-z0-9_]*$/;

export function normalize(node: Node): Node {
  // Special-case logical chains so chain collapses only fire at the OUTERMOST
  // chain level. Acorn parses `A || B || C` as the left-associative nested
  // shape `log(||, [log(||, [A, B]), C])`; if we let `mapChildren(normalize)`
  // run, the inner 2-term chain would collapse to `Q <= 2` before the third
  // term ever joins it, leaving a mixed `(Q <= 2) || (Q === 3)` form. Flatten
  // first across the full same-op spine, then normalize each leaf child.
  if (node.t === "log") {
    return normalizeLog(node);
  }

  // Recurse first
  const inner = mapChildren(node, normalize);

  // Numeric choice codes are often quoted in Qualtrics imports (`"1"`).
  if (
    inner.t === "lit" &&
    typeof inner.v === "string" &&
    /^\d+$/.test(inner.v)
  ) {
    return { t: "lit", v: Number(inner.v) };
  }

  // Bareword/string equivalence: a string-typed lit whose value is
  // identifier-shaped collapses to an ident. This means
  //   S5.contains(yogurt) === S5.contains("yogurt")
  //   S5 === "kroger"     === S5 === kroger
  // are all comparable post-normalization.
  if (
    inner.t === "lit" &&
    typeof inner.v === "string" &&
    IDENT_RE.test(inner.v)
  ) {
    return { t: "ident", name: inner.v };
  }

  // Arrow-function unwrapping: a single-param arrow whose body refers to
  // the parameter is semantically equivalent to its bare body when the
  // parameter is renamed to the canonical `choice`. ChoiceSource filters
  // are written either as `choice => choice.value !== 10` (full
  // arrow form, what most LLMs emit by default) or as `choice.value !== 10`
  // (bare-predicate form, what the tmo-pr-deact golden uses); both encode
  // the same predicate. By renaming the arrow's param to `choice` and
  // returning its body, we collapse `(c) => c.value !== 10`,
  // `(choice) => choice.value !== 10`, and `choice.value !== 10` onto the
  // same canonical shape. Multi-arg or zero-arg arrows are left intact —
  // they don't appear in survey filter contexts.
  if (inner.t === "arrow" && inner.params.length === 1) {
    const param = inner.params[0]!;
    const body = renameIdent(inner.body, param, "choice");
    return body;
  }

  // Iter-var alpha-conversion for for-expressions. The choice of iter-var
  // name is irrelevant to meaning, but it changes the serialized form.
  // Without this rule, splat-emitted IR (`__splat_it__`), Terraform-style
  // explicit comprehensions (`for c in arr : c.x`), and the goldens'
  // chosen names would all serialize differently and the diff would
  // treat them as distinct. Canonical names (`__v__` / `__k__`) are
  // chosen to be unambiguously synthetic so they never collide with a
  // user binding. `renameIdent` handles nested-shadowing correctly.
  if (inner.t === "listFor") {
    const newValueVar = "__v__";
    const newKeyVar = inner.keyVar ? "__k__" : null;
    let body = renameIdent(inner.body, inner.valueVar, newValueVar);
    if (inner.keyVar) body = renameIdent(body, inner.keyVar, newKeyVar!);
    let filter = inner.filter;
    if (filter) {
      filter = renameIdent(filter, inner.valueVar, newValueVar);
      if (inner.keyVar) filter = renameIdent(filter, inner.keyVar, newKeyVar!);
    }
    return {
      ...inner,
      valueVar: newValueVar,
      keyVar: newKeyVar,
      body,
      ...(filter ? { filter } : {}),
    };
  }
  if (inner.t === "objectFor") {
    const newValueVar = "__v__";
    const newKeyVar = inner.keyVar ? "__k__" : null;
    const rename = (n: Node): Node => {
      let r = renameIdent(n, inner.valueVar, newValueVar);
      if (inner.keyVar) r = renameIdent(r, inner.keyVar, newKeyVar!);
      return r;
    };
    return {
      ...inner,
      valueVar: newValueVar,
      keyVar: newKeyVar,
      keyExpr: rename(inner.keyExpr),
      valueExpr: rename(inner.valueExpr),
      ...(inner.filter ? { filter: rename(inner.filter) } : {}),
    };
  }

  // `.value` member-access sugar: a scalar/oneOf binding's `.value` is the
  // binding itself when used in an expression context. The runtime collapses
  // `Q.value === 1` and `Q === 1` to the same comparison, so the normalizer
  // does too. We only collapse non-computed `.value` access on an Identifier
  // base (the common shape produced by both LLMs and golden fixtures); other
  // member chains (`Q1.selected.length`) are left intact.
  if (
    inner.t === "member" &&
    !inner.computed &&
    inner.prop === "value" &&
    inner.obj.t === "ident"
  ) {
    return inner.obj;
  }

  // Matrix cell index sugar: `Q.value[k]` (Qualtrics / model) → `Q[k]`.
  // Matches the canonical per-row cell access produced by Qualtrics
  // `Q.row(k).value` flattening below.
  if (
    inner.t === "member" &&
    inner.computed &&
    /^\d+$/.test(inner.prop) &&
    inner.obj.t === "member" &&
    !inner.obj.computed &&
    inner.obj.prop === "value" &&
    inner.obj.obj.t === "ident"
  ) {
    return {
      t: "member",
      obj: inner.obj.obj,
      prop: inner.prop,
      computed: true,
    };
  }

  // Qualtrics matrix row call: `Q.row(k).value` → `Q[k]`.
  const rowCell = flattenQualtricsRowCellAccess(inner);
  if (rowCell) return rowCell;

  // Redundant `.value` on an indexed matrix cell: `Q[k].value` → `Q[k]`.
  if (
    inner.t === "member" &&
    !inner.computed &&
    inner.prop === "value" &&
    inner.obj.t === "member" &&
    inner.obj.computed &&
    /^\d+$/.test(inner.obj.prop) &&
    inner.obj.obj.t === "ident"
  ) {
    return inner.obj;
  }

  // Qualtrics matrix row answer count: `Q[k].length` / `Q.row(k).value.length`
  // → `length(Q[k])`.
  if (inner.t === "member" && !inner.computed && inner.prop === "length") {
    const cell = extractMatrixCellAccess(inner.obj);
    if (cell) {
      return {
        t: "call",
        callee: { t: "ident", name: "length" },
        args: [matrixCellAccess(cell.name, cell.row)],
      };
    }
  }

  // manyOf selection count: `Q.value.length` (Qualtrics reverse) → `Q.length`.
  if (
    inner.t === "member" &&
    !inner.computed &&
    inner.prop === "length" &&
    inner.obj.t === "member" &&
    !inner.obj.computed &&
    inner.obj.prop === "value" &&
    inner.obj.obj.t === "ident"
  ) {
    return {
      t: "member",
      obj: inner.obj.obj,
      prop: "length",
      computed: false,
    };
  }

  // manyOf selection count: `.size` aliases `.length` on a binding ident.
  if (
    inner.t === "member" &&
    !inner.computed &&
    inner.prop === "size" &&
    inner.obj.t === "ident"
  ) {
    return {
      t: "member",
      obj: inner.obj,
      prop: "length",
      computed: false,
    };
  }

  // `count(X)` function-call alias for `length(X)`. Both names denote the
  // "number of items" projection on manyOf/orderOf selections; LLM
  // candidates emit them interchangeably (`count(Q1) == 1` vs
  // `length(Q1) == 1`). We canonicalize on `length` since that is the
  // HCL standard library spelling and what the golden fixtures use most
  // often. Limited to bare-ident `count(...)` calls; member-call shapes
  // (`Math.count(...)`) are out of scope.
  if (
    inner.t === "call" &&
    inner.callee.t === "ident" &&
    inner.callee.name === "count" &&
    inner.args.length === 1
  ) {
    return { ...inner, callee: { t: "ident", name: "length" } };
  }

  // Zero-arg call on a bareword identifier collapses to the identifier.
  // Models routinely emit `usStates` and `usStates()` interchangeably for
  // helper / list references — both forms denote "invoke this helper" in
  // expression position. Limited to the bare-ident shape: `f.g()`, `f(x)`,
  // etc. retain their distinct semantics and are left alone.
  if (
    inner.t === "call" &&
    inner.args.length === 0 &&
    inner.callee.t === "ident"
  ) {
    return inner.callee;
  }

  // Set-membership: `contains(arr, value)` is semantically commutative on
  // the array argument. LLMs and goldens routinely list state codes /
  // brand codes / region codes in different orders that mean the same
  // bucket. By canonicalizing array-literal arguments to sort order, the
  // diff treats the two orderings as equivalent. Non-literal arguments
  // (binding refs, computed expressions) are left alone — sorting a
  // member-access result would change semantics.
  //
  // After sorting, also try collapsing `contains([1..N], X)` →
  // `X <= N` when the array is a contiguous integer range starting at 1
  // and X is a non-literal expression. This is the dual of the OR-chain
  // → `<=` rule downstream: the model that wrote
  //   contains([1, 2, 3], Q6.value)
  // and the golden that wrote
  //   Q6 <= 3
  // both encode "Q6 is in the first three codes". Collapsing here
  // means both forms normalize to the same `bin` shape and `==` /
  // `<=` rotation does the rest.
  if (
    inner.t === "call" &&
    inner.callee.t === "ident" &&
    inner.callee.name === "contains"
  ) {
    const args = inner.args.map((a) =>
      a.t === "arr" ? sortArrayLiteralItems(a) : a,
    );
    const collapsed = tryCollapseContainsRangeToBin(args);
    if (collapsed) return collapsed;
    return { ...inner, args };
  }

  // Double negation: !!x -> x
  if (
    inner.t === "unary" &&
    inner.op === "!" &&
    inner.arg.t === "unary" &&
    inner.arg.op === "!"
  ) {
    return inner.arg.arg;
  }

  // `!(Q === x)` / `!(Q == x)` → `Q !== x` (Qualtrics skip-logic vs program REM).
  if (inner.t === "unary" && inner.op === "!" && inner.arg.t === "bin") {
    const arg = inner.arg;
    if (arg.op === "===" || arg.op === "==") {
      return normalize({ ...arg, op: "!==" });
    }
    if (arg.op === "!==" || arg.op === "!=") {
      return normalize({ ...arg, op: "===" });
    }
  }

  // De Morgan's: !(A && B) -> !A || !B ; !(A || B) -> !A && !B
  if (inner.t === "unary" && inner.op === "!" && inner.arg.t === "log") {
    // Keep `!(Q[1]===k || Q[2]===k || …)` canonical — expanding to
    // `!Q[1]===k && …` defeats matrix-indexed chain collapse across env
    // re-normalization passes.
    if (
      inner.arg.op === "||" &&
      inner.arg.children.every((c) => isMatrixCellEquality(c))
    ) {
      return inner;
    }
    const negated = inner.arg.children.map((c): Node =>
      normalize({ t: "unary", op: "!", arg: c }),
    );
    const flipped = inner.arg.op === "&&" ? "||" : "&&";
    return normalize({ t: "log", op: flipped, children: negated });
  }

  // Normalize == / === and != / !==, then sort operands so equality is
  // commutative. For strict inequalities (`<` and `>`) against an integer
  // literal we canonicalize on the closed-bound form (`<=` / `>=`):
  //   X < N    →  X <= (N-1)
  //   X > N    →  X >= (N+1)
  //   N < X    →  X >= (N+1)
  //   N > X    →  X <= (N-1)
  // This collapses the two idioms `count < 2` and `count <= 1` (both very
  // common across LLM candidates) onto a single canonical form. Float
  // literals are left alone — the rotation would lose precision (`X < 2.5`
  // is not `X <= 1.5`) — and the rule never fires when both sides are
  // integer literals (no useful information to extract).
  if (inner.t === "bin") {
    let op = inner.op;
    if (op === "==" || op === "===") op = "===";
    if (op === "!=" || op === "!==") op = "!==";
    if (op === "===" || op === "!==") {
      const a = serialize(inner.left);
      const b = serialize(inner.right);
      if (a > b) {
        return { t: "bin", op, left: inner.right, right: inner.left };
      }
      return { ...inner, op };
    }
    if (op === "<" || op === ">") {
      const intRhs = asInt(inner.right);
      const intLhs = asInt(inner.left);
      if (intRhs !== undefined && intLhs === undefined) {
        const newOp = op === "<" ? "<=" : ">=";
        const delta = op === "<" ? -1 : 1;
        return {
          t: "bin",
          op: newOp,
          left: inner.left,
          right: { t: "lit", v: intRhs + delta },
        };
      }
      if (intLhs !== undefined && intRhs === undefined) {
        // `N < X` ≡ `X >= N+1`; `N > X` ≡ `X <= N-1`. We emit with the
        // ident-shape side on the left, matching how the equality branch
        // sorts its operands.
        const newOp = op === "<" ? ">=" : "<=";
        const delta = op === "<" ? 1 : -1;
        return {
          t: "bin",
          op: newOp,
          left: inner.right,
          right: { t: "lit", v: intLhs + delta },
        };
      }
    }
    return { ...inner, op };
  }

  return inner;
}

/**
 * Normalize a logical chain. Flattens same-op descendants first, then
 * normalizes each leaf, sorts/dedups, and finally tries to collapse contiguous
 * integer OR-chains starting at 1 to a `<=` range (and the dual on `&&`).
 */
function normalizeLog(node: Extract<Node, { t: "log" }>): Node {
  const op = node.op;
  const flat: Node[] = [];
  function flatten(n: Node): void {
    if (n.t === "log" && n.op === op) {
      for (const c of n.children) flatten(c);
    } else {
      flat.push(normalize(n));
    }
  }
  for (const c of node.children) flatten(c);

  // Commutative sort by serialized form, then dedup.
  flat.sort((a, b) => serialize(a).localeCompare(serialize(b)));
  const unique: Node[] = [];
  const seen = new Set<string>();
  for (const c of flat) {
    const key = serialize(c);
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(c);
    }
  }
  if (unique.length === 1) return unique[0]!;

  // Presence-guard elision (AND chains only): drop a `X.presented` /
  // `X.answered` conjunct when another conjunct in the same chain
  // *positively* references X in a way that already implies X has been
  // answered. Goldens and LLM candidates routinely add a guard "for
  // safety" (`S16.answered && contains(S16, 5)`) that is logically
  // redundant — `contains(S16, 5)` is false when S16 is unanswered, so the
  // guard adds no information. Eliding canonicalizes both forms onto the
  // unguarded shape so the diff treats them as equivalent.
  //
  // Only fires for AND. The implier-detection (`impliesAnswered`) is
  // conservative: only positive references count (a negated `!contains(X,
  // ...)` is true for unanswered X and so does not imply).
  let chain = unique;
  if (op === "&&" && chain.length >= 2) {
    chain = elideRedundantPresenceGuards(chain);
    if (chain.length === 1) return chain[0]!;
  }

  // OR-chain → range collapse:
  //   Q === 1 || Q === 2 || Q === 3   →   Q <= 3
  //   Q !== 1 && Q !== 2 && Q !== 3   →   Q > 3
  // Only fires for contiguous integer literal sets starting at 1, which is
  // safe within our domain (choice codes are always 1..N for matrix axes,
  // and screener "top-N box" / "bottom-N box" patterns also use that
  // baseline). The asymmetric default keeps non-1-anchored chains
  // (Q === 2 || Q === 3) in their literal set form for human review.
  const collapsed = tryCollapseChainToRange(op, chain);
  if (collapsed) return collapsed;

  const containsSet = tryCollapseContainsDisjunctionToSet(op, chain);
  if (containsSet) return containsSet;

  const matrixCollapsed = tryCollapseMatrixIndexedEqualityChain(op, chain);
  if (matrixCollapsed) return matrixCollapsed;

  return { t: "log", op, children: chain };
}

/**
 * Drop `X.presented` / `X.answered` conjuncts from an AND chain when another
 * conjunct positively references X in a way that already implies X has been
 * answered. Returns the (possibly shorter) array of conjuncts; preserves the
 * existing sort order so callers can continue downstream collapses.
 *
 * The guard pattern is `<ident>.presented` or `<ident>.answered` — anything
 * negated (`!X.answered`) or with a non-ident object (`Q.parent.answered`)
 * is left alone.
 */
function elideRedundantPresenceGuards(children: Node[]): Node[] {
  const guards: Array<{ idx: number; binding: string }> = [];
  for (let i = 0; i < children.length; i++) {
    const c = children[i]!;
    if (
      c.t === "member" &&
      !c.computed &&
      c.obj.t === "ident" &&
      (c.prop === "presented" || c.prop === "answered")
    ) {
      guards.push({ idx: i, binding: c.obj.name });
    }
  }
  if (guards.length === 0) return children;

  const toElide = new Set<number>();
  for (const guard of guards) {
    for (let i = 0; i < children.length; i++) {
      if (i === guard.idx || toElide.has(i)) continue;
      // X.presented is implied by anything that implies X.answered (since
      // answered ⇒ presented), so the same predicate covers both kinds.
      if (impliesAnswered(children[i]!, guard.binding)) {
        toElide.add(guard.idx);
        break;
      }
    }
  }
  if (toElide.size === 0) return children;
  return children.filter((_, i) => !toElide.has(i));
}

/**
 * Whether `node` evaluating to true is sufficient to conclude that the
 * binding `name` has been answered by the respondent. Conservative — we
 * only return true for shapes that are unambiguously false when the
 * binding has no value:
 *
 *   - `contains(X, …)`            false when X is empty/undefined
 *   - `X.answered`                trivially
 *   - `X.selected.<…>`            requires X to have a selection
 *   - `X <op> <lit>` for op in    `===`, `==`, `<`, `<=`, `>`, `>=`
 *     `<` / `<=` / `>` / `>=`     are all false when X is undefined; `===` /
 *     `===`, `==`                 `==` against a literal value (number,
 *                                 boolean, non-ident-shaped string) is false
 *                                 when X is undefined. `!==`, `!=`, and
 *                                 inequality with a non-literal RHS are
 *                                 deliberately excluded — those can be true
 *                                 for an unanswered binding.
 *   - `length(X) >= N` for N ≥ 1  forces a positive count
 *   - `length(X) === N` for N ≥ 1
 *   - `(A || B || …)`             implies if every disjunct does
 *   - `(A && B && …)`             implies if any conjunct does
 *
 * Negated forms, ternaries, and template literals are not introspected.
 */
function impliesAnswered(node: Node, name: string): boolean {
  if (
    node.t === "call" &&
    node.callee.t === "ident" &&
    node.callee.name === "contains" &&
    node.args.length === 2
  ) {
    // `contains(<binding>, <expr>)`: false when the first arg is empty
    // / undefined, so an unanswered binding makes the call false.
    if (node.args[0] !== undefined && isBindingRef(node.args[0], name)) {
      return true;
    }
    // `contains([...lits], <member-chain rooted at name>)`: a literal
    // array never contains the runtime's "unanswered" sentinel, and any
    // member-chain rooted at an unanswered binding evaluates to that
    // sentinel. So when the first arg is an array literal and the
    // second arg is a chain rooted at `name`, the call is false for
    // an unanswered binding — implying answered. This is the shape
    // the chain-to-contains normalization produces from the OR-chain
    // `(<chain> === k_1 || … || <chain> === k_n)`, so the redundant
    // `<binding>.presented` guard is correctly elided post-collapse.
    const arr = node.args[0];
    const target = node.args[1];
    if (
      arr !== undefined &&
      arr.t === "arr" &&
      target !== undefined &&
      isMemberChainRooted(target, name)
    ) {
      return true;
    }
  }

  if (
    node.t === "member" &&
    !node.computed &&
    node.prop === "answered" &&
    isBindingRef(node.obj, name)
  ) {
    return true;
  }

  // Bare member-chain access that passes through `<X>.selected` — used as a
  // truthy conjunct (`X.answered && X.selected.label`).
  if (accessesSelectedOf(node, name)) return true;

  if (node.t === "bin" && POSITIVE_BIN_OPS.has(node.op)) {
    // X <op> <lit> or <lit> <op> X — bare-ident shape.
    if (isBindingRef(node.left, name) && isPlainLit(node.right)) return true;
    if (isBindingRef(node.right, name) && isPlainLit(node.left)) return true;
    // Member-chain shape rooted at <X> compared to a literal: e.g.
    // `Q.value[1] === 5`, `Q.value === "a"`, `Q.cols[0] === 1`. The chain
    // bottoms out at `<X>`, which is undefined when X is unanswered, so
    // the comparison is false for any literal RHS — same logic as the
    // bare-ident case but with the outer `.value` sugar shut off by a
    // computed access (`Q.value[1]`) or by the matrix's per-row member
    // shape (`Q.r1`). Without this, every matrix `when` clause that
    // gates on `Q.value[N] == k` paid a redundant `.presented` guard
    // for the model side that elided it.
    //
    // We reuse the existing `accessesSelectedOf` shape for the
    // `.selected` chain (kept as a positive truthy conjunct). The new
    // member-chain check is strictly broader for the comparison branch.
    if (accessesSelectedOf(node.left, name)) return true;
    if (accessesSelectedOf(node.right, name)) return true;
    if (isMemberChainRooted(node.left, name) && isPlainLit(node.right)) {
      return true;
    }
    if (isMemberChainRooted(node.right, name) && isPlainLit(node.left)) {
      return true;
    }
  }

  if (
    node.t === "bin" &&
    node.left.t === "call" &&
    node.left.callee.t === "ident" &&
    node.left.callee.name === "length" &&
    node.left.args.length === 1 &&
    isBindingRef(node.left.args[0]!, name)
  ) {
    const rhs = asInt(node.right);
    if (rhs !== undefined) {
      if (node.op === ">=" && rhs >= 1) return true;
      if ((node.op === "===" || node.op === "==") && rhs >= 1) return true;
    }
  }

  if (node.t === "log" && node.op === "||") {
    return node.children.every((c) => impliesAnswered(c, name));
  }
  if (node.t === "log" && node.op === "&&") {
    return node.children.some((c) => impliesAnswered(c, name));
  }

  return false;
}

/**
 * Whether `node` is a member-access chain (any depth, any property names)
 * whose base ident is `name`. True for `X`, `X.value`, `X.value[1]`,
 * `X.cols[0].label`, `X.r1`, etc. — any chain that bottoms out at `<X>`.
 *
 * Used by `impliesAnswered`'s positive-comparison branch: a member chain
 * rooted at an unanswered binding evaluates to undefined, and `undefined
 * <op> <lit>` is false for any literal RHS in `===`/`==`/`<`/`<=`/`>`/`>=`
 * (the operators in `POSITIVE_BIN_OPS`). So the chain being equal to a
 * literal forces the binding to have been answered.
 *
 * Note: this is broader than `accessesSelectedOf` (which requires the
 * chain to traverse `.selected`). We keep `accessesSelectedOf` for the
 * separate "bare truthy conjunct" branch (where a `.selected.foo` chain
 * is meaningful even without a comparator); for the comparison branch
 * the broader chain check subsumes it.
 */
function isMemberChainRooted(node: Node, name: string): boolean {
  let cur: Node = node;
  while (cur.t === "member") cur = cur.obj;
  return cur.t === "ident" && cur.name === name;
}

/**
 * Whether `node` is a member-access chain rooted at `name` that passes through
 * a `.selected` property at some level. True for `X.selected`,
 * `X.selected.label`, `X.selected.attributes.region`, etc. — any case where
 * evaluating the chain requires X to have an answer.
 */
function accessesSelectedOf(node: Node, name: string): boolean {
  let cur: Node = node;
  let sawSelected = false;
  while (cur.t === "member") {
    if (!cur.computed && cur.prop === "selected") sawSelected = true;
    cur = cur.obj;
  }
  return cur.t === "ident" && cur.name === name && sawSelected;
}

const POSITIVE_BIN_OPS = new Set<string>(["===", "==", "<", "<=", ">", ">="]);

function isBindingRef(node: Node, name: string): boolean {
  return node.t === "ident" && node.name === name;
}

/**
 * A plain non-null literal. Excludes `null` (which would represent the
 * unanswered state in some encodings) so equality against null does not
 * count as evidence of having been answered.
 */
function isPlainLit(node: Node): boolean {
  return node.t === "lit" && node.v !== null;
}

/**
 * Detect an OR-chain (`||`) of equalities or an AND-chain (`&&`) of
 * inequalities on the same LHS against an integer set, and collapse it to a
 * single canonical shape:
 *
 *   - Contiguous range starting at 1 → `<=` / `>=` comparator (preserves
 *     the historical 1-anchored shape that meets the `tryCollapseContainsRangeToBin`
 *     output).
 *   - Any other set (non-1-anchored, non-contiguous, anchored elsewhere) →
 *     `contains([sorted lits], lhs)` for OR-chains, `!contains([sorted lits], lhs)`
 *     for AND-chains. This canonical form meets the model-side
 *     `contains([2,3,4,5], Q)` shape, so `(Q === 2 || Q === 3 || Q === 4 || Q === 5)`
 *     and `contains([2,3,4,5], Q)` diff-equal.
 */
/**
 * `contains(Q, 2) || contains(Q, 3)` → `contains([2, 3], Q)` — the shape
 * models write and the shape `tryCollapseChainToRange` emits for golden
 * OR-of-`===` chains after `.value` expansion.
 */
function tryCollapseContainsDisjunctionToSet(
  op: "&&" | "||",
  children: Node[],
): Node | undefined {
  if (op !== "||") return undefined;
  let ident: string | undefined;
  const codes: number[] = [];
  for (const child of children) {
    if (
      child.t !== "call" ||
      child.callee.t !== "ident" ||
      child.callee.name !== "contains" ||
      child.args.length !== 2
    ) {
      return undefined;
    }
    const [arg0, arg1] = child.args;
    if (arg0?.t !== "ident") return undefined;
    const lit = choiceCodeLit(arg1);
    if (lit === undefined) return undefined;
    if (ident === undefined) ident = arg0.name;
    else if (ident !== arg0.name) return undefined;
    codes.push(lit);
  }
  if (!ident || codes.length < 2) return undefined;
  codes.sort((a, b) => a - b);
  const dedup: number[] = [];
  for (const n of codes) {
    if (dedup.length === 0 || dedup[dedup.length - 1] !== n) dedup.push(n);
  }
  if (dedup.length < 2) return undefined;
  return {
    t: "call",
    callee: { t: "ident", name: "contains" },
    args: [
      { t: "arr", items: dedup.map((n) => ({ t: "lit", v: n }) as Node) },
      { t: "ident", name: ident },
    ],
  };
}

function choiceCodeLit(node: Node | undefined): number | undefined {
  if (!node || node.t !== "lit") return undefined;
  if (typeof node.v === "number" && Number.isInteger(node.v)) return node.v;
  if (typeof node.v === "string" && /^\d+$/.test(node.v)) return Number(node.v);
  return undefined;
}

function tryCollapseChainToRange(
  op: "&&" | "||",
  children: Node[],
): Node | undefined {
  const targetEq = op === "||" ? "===" : "!==";
  let lhsKey: string | undefined;
  let lhs: Node | undefined;
  const ints: number[] = [];
  for (const c of children) {
    if (c.t !== "bin" || c.op !== targetEq) return undefined;
    const sides = extractEqSides(c);
    if (!sides) return undefined;
    const key = serialize(sides.lhs);
    if (lhsKey === undefined) {
      lhsKey = key;
      lhs = sides.lhs;
    } else if (lhsKey !== key) {
      return undefined;
    }
    ints.push(sides.lit);
  }
  if (!lhs || ints.length < 2) return undefined;
  ints.sort((a, b) => a - b);
  // Drop duplicates (e.g. `Q === 1 || Q === 1` → set {1}).
  const dedup: number[] = [];
  for (const n of ints) {
    if (dedup.length === 0 || dedup[dedup.length - 1] !== n) dedup.push(n);
  }
  if (dedup.length < 2) return undefined;
  const isContiguousFromOne =
    dedup[0] === 1 && dedup.every((n, i) => i === 0 || n === dedup[i - 1]! + 1);
  if (isContiguousFromOne) {
    const max = dedup[dedup.length - 1]!;
    // Both branches emit a closed-bound comparator so the chain-collapse
    // output sits in the same canonical form as the integer-bound rotation
    // applied elsewhere in `normalize`. `Q !== 1 && Q !== 2 && Q !== 3`
    // becomes `Q >= 4` (rather than the looser `Q > 3`) so callers that see
    // the post-normalize form can compare it directly against `Q > 3` written
    // in source — the rotation applied to the latter also yields `Q >= 4`.
    const newOp = op === "||" ? "<=" : ">=";
    const bound = op === "||" ? max : max + 1;
    return {
      t: "bin",
      op: newOp,
      left: lhs,
      right: { t: "lit", v: bound },
    };
  }
  // Non-1-anchored fallback: collapse to `contains([sorted lits], lhs)`
  // (or `!contains(...)` for the AND-of-`!==` case). This meets the
  // contains-array shape the model side typically writes, so e.g.
  //   golden: (Q8 === 2 || Q8 === 3 || Q8 === 4 || Q8 === 5)
  //   model:  contains([2, 3, 4, 5], Q8.value)   (post-`.value` collapse)
  // both normalize to `contains([2, 3, 4, 5], Q8)`.
  const arr: Extract<Node, { t: "arr" }> = {
    t: "arr",
    items: dedup.map((n) => ({ t: "lit", v: n }) as Node),
  };
  const containsCall: Node = {
    t: "call",
    callee: { t: "ident", name: "contains" },
    args: [arr, lhs],
  };
  if (op === "||") return containsCall;
  return { t: "unary", op: "!", arg: containsCall };
}

/**
 * Return the integer value of a literal node, or undefined if the node is
 * not an integer literal. Floats and non-literal nodes return undefined —
 * we never want to rotate an inequality across a non-integer threshold
 * because the bound would lose precision.
 */
export function asInt(n: Node): number | undefined {
  if (n.t !== "lit") return undefined;
  if (typeof n.v !== "number") return undefined;
  if (!Number.isInteger(n.v)) return undefined;
  return n.v;
}

/**
 * For an equality `bin` whose two sides are an identifier-ish expression and a
 * literal integer (in either order), return `{ lhs, lit }`. Returns undefined
 * for shapes we can't safely rewrite (string literals, member chains on the
 * literal side, etc.).
 */
function extractEqSides(
  node: Extract<Node, { t: "bin" }>,
): { lhs: Node; lit: number } | undefined {
  const isIntLit = (n: Node): n is { t: "lit"; v: number } =>
    n.t === "lit" && typeof n.v === "number" && Number.isInteger(n.v);
  if (isIntLit(node.left) && !isIntLit(node.right)) {
    return { lhs: node.right, lit: node.left.v };
  }
  if (isIntLit(node.right) && !isIntLit(node.left)) {
    return { lhs: node.left, lit: node.right.v };
  }
  return undefined;
}

/**
 * Canonicalize an array literal's items by sorting on serialized form. Used
 * for `contains` arguments where the array semantically denotes a set
 * rather than a sequence.
 */
function sortArrayLiteralItems(
  node: Extract<Node, { t: "arr" }>,
): Extract<Node, { t: "arr" }> {
  const items = [...node.items].sort((a, b) =>
    serialize(a).localeCompare(serialize(b)),
  );
  return { t: "arr", items };
}

/**
 * Detect `contains([1, 2, …, N], X)` where the array is a contiguous
 * integer range starting at 1 (length ≥ 2) and X is a non-literal
 * expression, and rewrite to `X <= N`. Returns undefined for shapes that
 * don't match.
 *
 * Sibling of `tryCollapseChainToRange` (OR-chain → range collapse) — both
 * collapse "X is in the first N codes" idioms onto the same canonical
 * `<=` shape so the OR-form, the contains-array form, and the closed-bound
 * comparator form all normalize together.
 *
 * Constraints:
 *   - Array length ≥ 2 (a single-element `contains([1], X)` is `X === 1`,
 *     not `X <= 1`; let it stay as `===` after the array sort).
 *   - All items must be integer literals.
 *   - Sorted items must be the contiguous sequence [1, 2, …, N].
 *   - X (the second arg) must NOT be a literal — `contains([1, 2, 3], 2)`
 *     stays as a literal-folded boolean, not a useless `2 <= 3`.
 */
/**
 * Qualtrics adapter emits matrix row gates as `Q.row(k).value` (and
 * `.value.length` for SelectedAnswerCount). Flatten `Q.row(k)` to the
 * canonical matrix cell `Q[k]`.
 */
function flattenQualtricsRowCall(node: Node): Node | undefined {
  if (node.t !== "call") return undefined;
  if (node.callee.t !== "member" || node.callee.computed) return undefined;
  if (node.callee.prop !== "row" || node.callee.obj.t !== "ident") {
    return undefined;
  }
  if (node.args.length !== 1) return undefined;
  const row = asInt(node.args[0]!);
  if (row === undefined) return undefined;
  return {
    t: "member",
    obj: node.callee.obj,
    prop: String(row),
    computed: true,
  };
}

function flattenQualtricsRowCellAccess(node: Node): Node | undefined {
  if (node.t === "member" && !node.computed && node.prop === "value") {
    const rowCell = flattenQualtricsRowCall(node.obj);
    if (rowCell) return rowCell;
  }
  return flattenQualtricsRowCall(node);
}

/**
 * Collapse OR/AND chains of matrix cell equalities on the same binding:
 *   `Q[1] === 1 || Q[2] === 1`  and  `Q[1] !== 1 && Q[2] !== 1`
 * both canonicalize to `!(Q[1]===1 || Q[2]===1)` / the OR form so
 * Qualtrics row-count gates and model `Q.value[k]` checks meet.
 */
function tryCollapseMatrixIndexedEqualityChain(
  op: "&&" | "||",
  children: Node[],
): Node | undefined {
  const targetEq = op === "||" ? "===" : "!==";
  let matrixName: string | undefined;
  let lit: number | undefined;
  const rows: number[] = [];

  for (const c of children) {
    if (c.t !== "bin" || c.op !== targetEq) return undefined;
    const sides = extractEqSides(c);
    if (!sides) return undefined;
    const cell = extractMatrixCellAccess(sides.lhs);
    if (!cell) return undefined;
    if (matrixName === undefined) {
      matrixName = cell.name;
      lit = sides.lit;
    } else if (matrixName !== cell.name || lit !== sides.lit) {
      return undefined;
    }
    rows.push(cell.row);
  }

  if (!matrixName || lit === undefined || rows.length < 2) return undefined;
  rows.sort((a, b) => a - b);
  const dedup: number[] = [];
  for (const r of rows) {
    if (dedup.length === 0 || dedup[dedup.length - 1] !== r) dedup.push(r);
  }
  if (dedup.length < 2) return undefined;

  const orChildren: Node[] = dedup.map((row) => ({
    t: "bin",
    op: "===",
    left: matrixCellAccess(matrixName, row),
    right: { t: "lit", v: lit },
  }));
  const orNode: Node = { t: "log", op: "||", children: orChildren };
  if (op === "||") return orNode;
  return { t: "unary", op: "!", arg: orNode };
}

export function extractMatrixCellAccess(
  node: Node,
): { name: string; row: number } | undefined {
  if (node.t !== "member" || !node.computed || !/^\d+$/.test(node.prop)) {
    return undefined;
  }
  if (node.obj.t !== "ident") return undefined;
  return { name: node.obj.name, row: Number(node.prop) };
}

function matrixCellAccess(name: string, row: number): Node {
  return {
    t: "member",
    obj: { t: "ident", name },
    prop: String(row),
    computed: true,
  };
}

function isMatrixCellEquality(node: Node): boolean {
  if (node.t !== "bin" || node.op !== "===") return false;
  const sides = extractEqSides(node);
  if (!sides) return false;
  return extractMatrixCellAccess(sides.lhs) !== undefined;
}

function tryCollapseContainsRangeToBin(args: Node[]): Node | undefined {
  if (args.length !== 2) return undefined;
  const [arr, val] = args;
  if (arr === undefined || val === undefined) return undefined;
  if (arr.t !== "arr") return undefined;
  if (val.t === "lit") return undefined;
  if (arr.items.length < 2) return undefined;
  const ints: number[] = [];
  for (const item of arr.items) {
    const n = asInt(item);
    if (n === undefined) return undefined;
    ints.push(n);
  }
  ints.sort((a, b) => a - b);
  if (ints[0] !== 1) return undefined;
  for (let i = 1; i < ints.length; i++) {
    if (ints[i] !== ints[i - 1]! + 1) return undefined;
  }
  const max = ints[ints.length - 1]!;
  return {
    t: "bin",
    op: "<=",
    left: val,
    right: { t: "lit", v: max },
  };
}
