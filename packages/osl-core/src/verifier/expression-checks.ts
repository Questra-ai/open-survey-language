/**
 * Expression scope check — verifies every identifier referenced in an
 * expression is in scope, and every member access uses a property the
 * resource kind exposes.
 *
 * Driven by three registries:
 *   - `EXPRESSION_MEMBERS` (which members exist + which kinds expose them).
 *   - `STANDARD_FUNCTIONS` (callable helpers).
 *   - `SURVEY_GLOBALS` (runtime context names).
 *
 * Every in-scope name is sourced from one of those registries — no
 * hand-maintained allowlists.
 */
import {
  getExpressionMember,
  parseExpression,
  resourceKindExposesMember,
  SESSION_ROOT,
  sessionExposesMember,
  STANDARD_FUNCTIONS,
  SURVEY_GLOBALS,
  type Node,
} from "../expressions/index.ts";
import {
  formatFunctionValueType,
  functionValueTypeAssignable,
  type FunctionValueType,
} from "../shared/function-value-type.ts";
import type { Finding, Scope } from "../resources/registry.ts";
import { PageOutputSchema } from "../resources/page-timing.ts";
import { schemaValueType } from "../shared/schema-value-type.ts";
import { memberType, type ValueType } from "../expressions/value-types.ts";
import { scopeHasName, scopeLookupKind } from "./scope.ts";

/**
 * Always-in-scope names: literal keywords plus the runtime objects
 * (`Math`, `Date`) which the language treats as namespaces. Joined with
 * the function and global registries below.
 */
const KEYWORD_BUILTINS: ReadonlyArray<string> = [
  "true",
  "false",
  "null",
  "undefined",
  "Math",
  "Date",
];

const BUILTIN_IDENTIFIERS: ReadonlySet<string> = new Set<string>([
  ...KEYWORD_BUILTINS,
  ...STANDARD_FUNCTIONS.map((f) => f.name),
  ...SURVEY_GLOBALS,
]);

type ExpressionScopeOptions = {
  undeclaredIdentifierLevel?: Finding["level"];
  arrayBindingScalarComparisonLevel?: Finding["level"];
  /** Host type for a top-level call to a user-declared `function`. */
  expectedFunctionReturn?: FunctionValueType;
};

export function isBuiltin(id: string): boolean {
  return BUILTIN_IDENTIFIERS.has(id);
}

/**
 * Returns true when `expr` references the identifier `name` as the root
 * of any reference chain (bare `name`, `name.member`, etc.). Used by the
 * choice-level self-reference check to catch option `showIf` expressions
 * that gate visibility on the parent ask's own data — a chicken-and-egg
 * condition that target platforms (Decipher in particular) reject at
 * upload time with "data reference to X which does not have data yet".
 */
export function expressionMentionsIdentifier(
  expr: string,
  name: string,
): boolean {
  const parsed = parseExpression(expr, { preserveComputedKeys: true });
  if (!parsed.ok) return false;
  return collectReferences(parsed.node).some((r) => r.root === name);
}

export function checkExpressionScope(
  expr: string,
  path: string,
  scope: Scope,
  findings: Finding[],
  /**
   * Extra identifiers that are in scope for this expression but NOT in the
   * program-wide declared registry. Used to inject the implicit single-arg
   * param of a `ChoiceSource.filter` predicate (canonically `choice`, with
   * common alternates `c` / `item`) so the bare-body filter form
   * (`"choice.value !== 99"`) verifies cleanly without a spurious
   * "undeclared identifier" finding.
   */
  extraBuiltins?: ReadonlySet<string>,
  opts: ExpressionScopeOptions = {},
): void {
  const parsed = parseExpression(expr, { preserveComputedKeys: true });
  if (!parsed.ok) {
    findings.push({
      path,
      level: "low",
      reason: `expression failed to parse: ${parsed.error}`,
    });
    return;
  }
  checkChoiceValueReferences(parsed.node, path, scope, findings);
  checkArrayBindingScalarComparison(
    parsed.node,
    path,
    scope,
    findings,
    opts.arrayBindingScalarComparisonLevel,
    extraBuiltins,
  );
  checkUserFunctionCalls(
    parsed.node,
    path,
    scope,
    findings,
    opts.expectedFunctionReturn,
  );
  // Two-axis check: (a) every root identifier is in scope; (b) every
  // member access on a name uses a field that the resource's kind
  // exposes (`.presented` / `.value` / `.answered`).
  const refs = collectReferences(
    parsed.node,
    (name) => scopeLookupKind(scope, name) === "page",
  );
  for (const ref of refs) {
    if (ref.root === SESSION_ROOT) {
      if (ref.member !== null && !sessionExposesMember(ref.member)) {
        findings.push({
          path,
          level: "low",
          reason: `expression references "${ref.root}.${ref.member}" but session does not expose ".${ref.member}"`,
        });
      }
      continue;
    }
    if (isBuiltin(ref.root)) continue;
    if (scope.loopIterators?.has(ref.root)) continue;
    if (extraBuiltins && extraBuiltins.has(ref.root)) continue;
    if (!scopeHasName(scope, ref.root)) {
      findings.push({
        path,
        level: opts.undeclaredIdentifierLevel ?? "medium",
        reason: `expression references undeclared identifier "${ref.root}"`,
      });
      continue;
    }
    if (ref.member !== null) {
      const kind = scopeLookupKind(scope, ref.root);
      if (kind === undefined) continue;
      // Page telemetry is a closed structural output; derive every nested key
      // from its owning schema, without tightening unrelated legacy contracts.
      if (kind === "page" && ref.members && ref.members.length > 1) {
        let type: ValueType = schemaValueType(PageOutputSchema);
        if (resourceKindExposesMember(kind, ref.members[0]!) === true) {
          for (const member of ref.members) {
            const next = memberType(type, member);
            if (next === "any") {
              findings.push({
                path,
                level: "low",
                reason: `page output "${ref.root}.${ref.members.join(".")}" does not expose member "${member}"`,
              });
              break;
            }
            type = next;
          }
        }
      }
      // User functions are callables, not value bindings — `.value` etc. are invalid.
      if (kind === "function") {
        findings.push({
          path,
          level: "medium",
          reason: `expression references "${ref.root}.${ref.member}" but function resources are callables — use ${ref.root}(…)`,
        });
        continue;
      }

      // Cross-boundary forEach access: `<loopName>.<bodyResourceName>`
      // lifts a per-iteration body binding to a `T[]` of length
      // `iterations` — the canonical way to read a loop-body resource
      // from outside the loop. The result is always an array; further
      // member access (`<loop>.<body>.<x>`) is forbidden — steer to
      // `pluck(loop.body, "x")`.
      if (kind === "forEach") {
        const bodyMembers = scope.loopBodies.get(ref.root);
        if (bodyMembers !== undefined && bodyMembers.has(ref.member)) {
          if (ref.trailingMember !== undefined) {
            findings.push({
              path,
              level: "medium",
              reason: `member chain "${ref.root}.${ref.member}.${ref.trailingMember}" broadcasts member access over an array — \`${ref.root}.${ref.member}\` is a per-iteration array (one entry per loop iteration); use a splat \`${ref.root}.${ref.member}[*].${ref.trailingMember}\` (or the equivalent \`[for it in ${ref.root}.${ref.member} : it.${ref.trailingMember}]\`) to extract a property from every entry`,
            });
          }
          continue;
        }
      }

      // Matrix `<X>.r<digits>` shorthand — borrowed from Decipher /
      // Confirmit conventions where row IDs literally look like `r1`,
      // `r2`. Our IR keeps row codes as the row Choice's `value`
      // literal (typically integers), so the canonical access is
      // `<X>.value[<rowCode>]`. Surface a targeted finding so authors
      // and LLM candidates get the exact rewrite rather than the
      // generic "matrix does not expose .r1" message that would land
      // via `resourceKindExposesMember` once `r1` lookups in
      // EXPRESSION_MEMBERS return `undefined` (treated as
      // "don't-flag"). Also covers `<X>.c<digits>` for column-side
      // shorthand (less common but follows the same pattern).
      if (kind === "matrix") {
        const rowMatch = /^r(\d+)$/.exec(ref.member);
        const colMatch = /^c(\d+)$/.exec(ref.member);
        if (rowMatch) {
          const idx = rowMatch[1]!;
          findings.push({
            path,
            level: "medium",
            reason: `expression references "${ref.root}.${ref.member}" but matrix rows are accessed via \`${ref.root}.value[${idx}]\` (the row's integer \`value\` as the key) — the \`.r${idx}\` shorthand is not part of the IR`,
          });
          continue;
        }
        if (colMatch) {
          const idx = colMatch[1]!;
          findings.push({
            path,
            level: "medium",
            reason: `expression references "${ref.root}.${ref.member}" but matrix columns are accessed via the per-row cell record (\`${ref.root}.value[<rowCode>][${idx}]\` for rate/allocate, or \`contains(${ref.root}.value[<rowCode>], ${idx})\` for pickMany) — the \`.c${idx}\` shorthand is not part of the IR`,
          });
          continue;
        }
      }

      const exposes = resourceKindExposesMember(kind, ref.member);
      if (exposes === false) {
        findings.push({
          path,
          level: "low",
          reason: `expression references "${ref.root}.${ref.member}" but ${kind} does not expose ".${ref.member}"`,
        });
      }
      // Array-broadcast detection: if `<root>.<member>` returns an array
      // and the chain continues into a trailing member, the author is
      // implicitly broadcasting `.trailingMember` over the array. Steer
      // them to a for-expression instead.
      if (ref.trailingMember !== undefined) {
        const memberSpec = getExpressionMember(ref.member, kind);
        if (
          memberSpec?.returnsArrayOnKind &&
          memberSpec.returnsArrayOnKind(kind) === true
        ) {
          findings.push({
            path,
            level: "medium",
            reason: `member chain "${ref.root}.${ref.member}.${ref.trailingMember}" broadcasts member access over an array — use a splat \`${ref.root}.${ref.member}[*].${ref.trailingMember}\` (or the equivalent \`[for it in ${ref.root}.${ref.member} : it.${ref.trailingMember}]\`) instead`,
          });
        }
      }
    }
  }
}

/**
 * Arity (+ optional host return-type) checks for calls to user-declared
 * `function` resources.
 */
function checkUserFunctionCalls(
  node: Node,
  path: string,
  scope: Scope,
  findings: Finding[],
  expectedFunctionReturn?: FunctionValueType,
): void {
  const checkCall = (
    n: Extract<Node, { t: "call" }>,
    isRoot: boolean,
  ): void => {
    if (n.callee.t === "ident") {
      const fn = scope.functions.get(n.callee.name);
      if (fn !== undefined) {
        const params = fn.params;
        const variadic = params.some((p) => p.variadic);
        const minArgs = variadic
          ? Math.max(0, params.length - 1)
          : params.length;
        const maxArgs = variadic ? Infinity : params.length;
        const argc = n.args.length;
        if (argc < minArgs || argc > maxArgs) {
          const expect = variadic
            ? `at least ${minArgs}`
            : String(params.length);
          findings.push({
            path,
            level: "medium",
            reason: `function "${fn.name}" called with ${argc} argument(s); expected ${expect}`,
          });
        }
        if (
          isRoot &&
          expectedFunctionReturn !== undefined &&
          !functionValueTypeAssignable(fn.returns, expectedFunctionReturn)
        ) {
          findings.push({
            path,
            level: "medium",
            reason: `function "${fn.name}" returns ${formatFunctionValueType(fn.returns)} but host expects ${formatFunctionValueType(expectedFunctionReturn)}`,
          });
        }
      }
    }
  };

  const visit = (n: Node): void => {
    switch (n.t) {
      case "call": {
        checkCall(n, false);
        visit(n.callee);
        for (const a of n.args) visit(a);
        return;
      }
      case "member":
        visit(n.obj);
        return;
      case "unary":
        visit(n.arg);
        return;
      case "bin":
        visit(n.left);
        visit(n.right);
        return;
      case "log":
        for (const c of n.children) visit(c);
        return;
      case "cond":
        visit(n.test);
        visit(n.cons);
        visit(n.alt);
        return;
      case "arr":
        for (const i of n.items) visit(i);
        return;
      case "obj":
        for (const [, v] of n.entries) visit(v);
        return;
      case "arrow":
        visit(n.body);
        return;
      case "listFor":
        visit(n.source);
        visit(n.body);
        if (n.filter) visit(n.filter);
        return;
      case "objectFor":
        visit(n.source);
        visit(n.keyExpr);
        visit(n.valueExpr);
        if (n.filter) visit(n.filter);
        return;
      case "tpl":
        for (const e of n.exprs) visit(e);
        return;
      default:
        return;
    }
  };
  // Host return-type assignability only applies when the expression is
  // itself a call (compute "x" { expression = Foo(...) }). Nested calls
  // still get arity checks via `visit`.
  if (node.t === "call") {
    checkCall(node, true);
    visit(node.callee);
    for (const a of node.args) visit(a);
  } else {
    visit(node);
  }
}

type ReferenceUse = {
  root: string;
  /** First member-access property name, or null for bare identifier use. */
  member: string | null;
  /**
   * Second member-access property name when the chain has length >= 3
   * (`Q1.selected.label`). Used by the array-broadcast detector to flag
   * member access over an array-returning member.
   */
  trailingMember?: string;
  members?: string[];
};

/**
 * Walk the parsed expression and collect "reference uses" — the leftmost
 * name in any member chain plus up to the first two member-access
 * properties.
 *
 * - `Q1` → `{ root: 'Q1', member: null }`.
 * - `Q1.presented` → `{ root: 'Q1', member: 'presented' }`.
 * - `Q1.selected.label` → `{ root: 'Q1', member: 'selected', trailingMember: 'label' }`.
 * - `Q1.selected.label.length` (4-deep) → recurses on the inner 3-deep
 *   chain and emits the same record as `Q1.selected.label`.
 *
 * The `trailingMember` is consumed by the array-broadcast check. Full static
 * chains additionally validate closed page output shapes. Other kinds retain
 * their existing member policy.
 */
function collectReferences(
  node: Node,
  pageRoot: (name: string) => boolean = () => false,
): ReferenceUse[] {
  const out: ReferenceUse[] = [];
  const localScope: Set<string>[] = [];

  function isLocal(name: string): boolean {
    for (let i = localScope.length - 1; i >= 0; i--) {
      if (localScope[i]!.has(name)) return true;
    }
    return false;
  }

  function visit(n: Node): void {
    switch (n.t) {
      case "ident":
        if (!isLocal(n.name)) out.push({ root: n.name, member: null });
        return;
      case "member": {
        const members: string[] = [];
        let root: Node = n;
        let computed = false;
        while (
          root.t === "member" &&
          (!root.computed || root.computedKey?.t === "lit")
        ) {
          computed ||= root.computed;
          members.unshift(
            root.computed && root.computedKey?.t === "lit"
              ? String(root.computedKey.v)
              : root.prop,
          );
          root = root.obj;
        }
        if (computed && root.t === "ident" && pageRoot(root.name)) {
          if (!isLocal(root.name))
            out.push({
              root: root.name,
              member: members[0]!,
              trailingMember: members[1],
              members,
            });
          return;
        }
        members.length = 0;
        root = n;
        while (root.t === "member" && !root.computed) {
          members.unshift(root.prop);
          root = root.obj;
        }
        if (root.t === "ident") {
          if (!isLocal(root.name))
            out.push({
              root: root.name,
              member: members[0]!,
              trailingMember: members[1],
              members,
            });
          return;
        }
        // 3-deep: identifier . member . NAMED-member — capture all three so
        // the array-broadcast detector can see the trailing property.
        // Skip when the outer hop is computed indexing (`X.selected[0]`)
        // because indexing returns a single element, not a broadcast.
        if (n.obj.t === "member" && n.obj.obj.t === "ident" && !n.computed) {
          if (!isLocal(n.obj.obj.name)) {
            out.push({
              root: n.obj.obj.name,
              member: n.obj.prop,
              trailingMember: n.prop,
            });
          }
          return;
        }
        // 2-deep: identifier . member (or identifier[N] indexed) — the
        // common case. Indexed access still records the root/member so
        // scope checks fire.
        if (n.obj.t === "ident") {
          if (!isLocal(n.obj.name)) {
            out.push({ root: n.obj.name, member: n.prop });
          }
          return;
        }
        // Deeper or non-ident LHS — recurse to find any chains within.
        visit(n.obj);
        return;
      }
      case "call":
        visit(n.callee);
        for (const a of n.args) visit(a);
        return;
      case "unary":
        visit(n.arg);
        return;
      case "bin":
        visit(n.left);
        visit(n.right);
        return;
      case "log":
        for (const c of n.children) visit(c);
        return;
      case "cond":
        visit(n.test);
        visit(n.cons);
        visit(n.alt);
        return;
      case "arr":
        for (const i of n.items) visit(i);
        return;
      case "obj":
        for (const [, v] of n.entries) visit(v);
        return;
      case "arrow":
        localScope.push(new Set(n.params));
        visit(n.body);
        localScope.pop();
        return;
      case "listFor": {
        // Source is evaluated in the OUTER scope.
        visit(n.source);
        // Body and filter see the iter vars.
        const iters = new Set<string>([n.valueVar]);
        if (n.keyVar) iters.add(n.keyVar);
        localScope.push(iters);
        visit(n.body);
        if (n.filter) visit(n.filter);
        localScope.pop();
        return;
      }
      case "objectFor": {
        visit(n.source);
        const iters = new Set<string>([n.valueVar]);
        if (n.keyVar) iters.add(n.keyVar);
        localScope.push(iters);
        visit(n.keyExpr);
        visit(n.valueExpr);
        if (n.filter) visit(n.filter);
        localScope.pop();
        return;
      }
      case "tpl":
        for (const e of n.exprs) visit(e);
        return;
      default:
        return;
    }
  }
  visit(node);
  return out;
}

// ---------------------------------------------------------------------------
// Choice-value existence check
// ---------------------------------------------------------------------------

/**
 * Detect expressions that reference a literal value `V` against a
 * choice-backed binding `X` where `V` is not one of `X`'s declared
 * choice values. Catches the classic "prose typo" failure mode where
 * the source document references a value on the wrong question
 * (e.g. `contains(S6, 5)` when "Cereal" is at S5, not S6).
 *
 * Only fires when:
 *   - `X` is a statically-choice-backed resource (its choice set is
 *     known at verify time — `oneOf` / `manyOf` / `orderOf` / `compute`
 *     with `static` choices, or `choiceList` / `sample` with inline items).
 *   - `V` is a literal (number / string / boolean), not a computed
 *     expression — runtime values can't be checked.
 *
 * Patterns detected:
 *   - `contains(X, V)`           — multi-select membership.
 *   - `contains(X.value, V)`     — same, with explicit `.value`.
 *   - `X == V` / `X != V` / strict variants — single-select equality.
 *   - `X.value == V` / strict / negated — same with explicit `.value`.
 *   - Symmetric: `V == X` / `V == X.value`.
 *
 * The finding text is structured so the streaming retry loop can
 * recognize it via a regex hook in `composeRetryHint` — see
 * `questra-agent.ts`. When the same value IS declared on a different
 * binding, the suggestion text names that binding so the model has a
 * concrete corrective target.
 */
export function checkChoiceValueReferences(
  node: Node,
  path: string,
  scope: Scope,
  findings: Finding[],
): void {
  const seen = new Set<string>();
  const visit = (n: Node): void => {
    switch (n.t) {
      case "call": {
        if (
          n.callee.t === "ident" &&
          n.callee.name === "contains" &&
          n.args.length >= 2
        ) {
          const binding = extractBindingRoot(n.args[0]!);
          const value = extractLiteralValue(n.args[1]!);
          if (binding !== undefined && value !== undefined) {
            checkPair(binding, value, path, scope, findings, seen);
          }
        }
        for (const a of n.args) visit(a);
        visit(n.callee);
        return;
      }
      case "bin": {
        if (
          n.op === "==" ||
          n.op === "!=" ||
          n.op === "===" ||
          n.op === "!=="
        ) {
          // Try left as binding + right as literal, and vice-versa.
          let binding = extractBindingRoot(n.left);
          let value = extractLiteralValue(n.right);
          if (binding === undefined || value === undefined) {
            binding = extractBindingRoot(n.right);
            value = extractLiteralValue(n.left);
          }
          if (binding !== undefined && value !== undefined) {
            checkPair(binding, value, path, scope, findings, seen);
          }
        }
        visit(n.left);
        visit(n.right);
        return;
      }
      case "unary":
        visit(n.arg);
        return;
      case "log":
        for (const c of n.children) visit(c);
        return;
      case "cond":
        visit(n.test);
        visit(n.cons);
        visit(n.alt);
        return;
      case "arr":
        for (const i of n.items) visit(i);
        return;
      case "obj":
        for (const [, v] of n.entries) visit(v);
        return;
      case "arrow":
        visit(n.body);
        return;
      case "listFor":
        visit(n.source);
        visit(n.body);
        if (n.filter) visit(n.filter);
        return;
      case "objectFor":
        visit(n.source);
        visit(n.keyExpr);
        visit(n.valueExpr);
        if (n.filter) visit(n.filter);
        return;
      case "tpl":
        for (const e of n.exprs) visit(e);
        return;
      case "member":
        visit(n.obj);
        return;
      default:
        return;
    }
  };
  visit(node);
}

/**
 * Kind-aware comparison-shape check — flags scalar `==` / `!=` against
 * a binding whose value is an ARRAY (`manyOf`, `orderOf`). The canonical
 * idiom for array-valued bindings is `contains(Q, v)` / `!contains(Q, v)`,
 * not `Q == v` / `Q != v` / `Q.value == v` / `Q.value != v` (which
 * compares the entire array to a scalar literal instead of testing membership).
 *
 * Accepted shapes that this check probes:
 *   - `X == V` / `X != V` / strict variants — and symmetric `V == X`.
 *   - `X.value == V` / strict / negated — and symmetric `V == X.value`.
 *
 * The literal `V` must be a non-null scalar (string / number / boolean) —
 * `Q.value == null` is left alone because authors sometimes use it as a
 * (suboptimal) "answered" check; the existing presence-guard guidance
 * steers them to `Q.answered` / `!Q.answered` separately.
 *
 * The finding defaults to `medium`; conversion can opt into `low` to retry.
 * It includes membership rewrites (`contains(...)` / `!contains(...)`) and
 * distinguishes them from per-choice filters.
 */
export function checkArrayBindingScalarComparison(
  node: Node,
  path: string,
  scope: Scope,
  findings: Finding[],
  level: Finding["level"] = "medium",
  localNames: ReadonlySet<string> = new Set(),
): void {
  const seen = new Set<string>();
  const localScope: ReadonlySet<string>[] = [localNames];
  const isLocal = (name: string) =>
    localScope.some((locals) => locals.has(name));
  const visit = (n: Node): void => {
    switch (n.t) {
      case "bin": {
        if (
          n.op === "==" ||
          n.op === "!=" ||
          n.op === "===" ||
          n.op === "!=="
        ) {
          // Try left-as-binding / right-as-literal, then symmetric.
          let binding = extractBindingRoot(n.left);
          let value = extractLiteralValue(n.right);
          if (binding === undefined || value === undefined) {
            binding = extractBindingRoot(n.right);
            value = extractLiteralValue(n.left);
          }
          if (
            binding !== undefined &&
            value !== undefined &&
            !isLocal(binding)
          ) {
            checkArrayBindingPair(
              binding,
              value,
              n.op,
              path,
              scope,
              findings,
              seen,
              level,
            );
          }
        }
        visit(n.left);
        visit(n.right);
        return;
      }
      case "call":
        for (const a of n.args) visit(a);
        visit(n.callee);
        return;
      case "unary":
        visit(n.arg);
        return;
      case "log":
        for (const c of n.children) visit(c);
        return;
      case "cond":
        visit(n.test);
        visit(n.cons);
        visit(n.alt);
        return;
      case "arr":
        for (const i of n.items) visit(i);
        return;
      case "obj":
        for (const [, v] of n.entries) visit(v);
        return;
      case "arrow":
        localScope.push(new Set(n.params));
        visit(n.body);
        localScope.pop();
        return;
      case "listFor": {
        visit(n.source);
        const locals = new Set([n.valueVar]);
        if (n.keyVar) locals.add(n.keyVar);
        localScope.push(locals);
        visit(n.body);
        if (n.filter) visit(n.filter);
        localScope.pop();
        return;
      }
      case "objectFor": {
        visit(n.source);
        const locals = new Set([n.valueVar]);
        if (n.keyVar) locals.add(n.keyVar);
        localScope.push(locals);
        visit(n.keyExpr);
        visit(n.valueExpr);
        if (n.filter) visit(n.filter);
        localScope.pop();
        return;
      }
      case "tpl":
        for (const e of n.exprs) visit(e);
        return;
      case "member":
        visit(n.obj);
        return;
      default:
        return;
    }
  };
  visit(node);
}

function checkArrayBindingPair(
  binding: string,
  value: string | number | boolean,
  op: "==" | "!=" | "===" | "!==",
  path: string,
  scope: Scope,
  findings: Finding[],
  seen: Set<string>,
  level: Finding["level"],
): void {
  const kind = scopeLookupKind(scope, binding);
  if (kind !== "manyOf" && kind !== "orderOf") return;

  const dedupeKey = `${binding}\u0000${op}\u0000${formatValue(value)}`;
  if (seen.has(dedupeKey)) return;
  seen.add(dedupeKey);

  const negated = op === "!=" || op === "!==";
  // Display literal for the prose finding: strings get quoted, primitives
  // render bare. Distinct from `formatValue` (which wraps numbers in
  // backticks for the surrounding "did you mean" sentence) — here the
  // literal sits inside an HCL rewrite expression where bare-number is
  // the natural form.
  const litRepr = typeof value === "string" ? `"${value}"` : String(value);
  const rewrite = negated
    ? `!contains(${binding}, ${litRepr})`
    : `contains(${binding}, ${litRepr})`;
  const kindLabel = kind === "manyOf" ? "multi-select" : "ranked";

  findings.push({
    path,
    level,
    reason: `expression compares \`${binding}\` (a ${kindLabel} \`${kind}\` binding — its value is an array) against scalar literal ${litRepr}; this compares the whole array, not membership. Use \`${rewrite}\` for a question-level membership test; to filter choices, compare the current choice's value instead`,
  });
}

/**
 * If `n` is a binding reference suitable for choice-value lookup, return
 * the binding's root identifier name; otherwise return `undefined`.
 *
 * Accepted shapes:
 *   - `X`            (bare ident)
 *   - `X.value`      (explicit `.value` accessor — semantically the
 *                    same as bare X for value comparison)
 *
 * Rejected: deeper member chains, computed indexing, calls, etc. — those
 * carry richer semantics that the value-existence check shouldn't try
 * to interpret.
 */
function extractBindingRoot(n: Node): string | undefined {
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

/**
 * If `n` is a literal value compatible with `ChoiceValue`
 * (string / number / boolean), return it; otherwise return `undefined`.
 * `null` literals are skipped — `null` is never a valid choice value.
 */
function extractLiteralValue(n: Node): string | number | boolean | undefined {
  if (n.t !== "lit") return undefined;
  if (n.v === null) return undefined;
  return n.v;
}

function checkPair(
  binding: string,
  value: string | number | boolean,
  path: string,
  scope: Scope,
  findings: Finding[],
  seen: Set<string>,
): void {
  const choices = scope.choiceValues.get(binding);
  if (choices === undefined) return; // Not a statically-choice-backed binding — can't validate.
  if (choices.has(value)) return; // Value is valid.

  // Dedupe per (binding, value) pair so a single expression that
  // mentions the same erroneous pair multiple times only emits once.
  const dedupeKey = `${binding}\u0000${formatValue(value)}`;
  if (seen.has(dedupeKey)) return;
  seen.add(dedupeKey);

  // Look for OTHER bindings in scope that DO have this value — the
  // typical "did you mean S5?" case for a prose typo on the question
  // reference.
  const elsewhere: string[] = [];
  for (const [otherName, otherValues] of scope.choiceValues) {
    if (otherName === binding) continue;
    if (otherValues.has(value)) elsewhere.push(otherName);
  }

  const valueRepr = formatValue(value);
  const choiceListRepr = summarizeChoices(choices);
  let suggestion = "";
  if (elsewhere.length === 1) {
    suggestion = ` — value ${valueRepr} IS declared on \`${elsewhere[0]}\`; did you mean that binding instead?`;
  } else if (elsewhere.length > 1) {
    suggestion = ` — value ${valueRepr} IS declared on ${elsewhere.map((n) => `\`${n}\``).join(", ")}; did you mean one of those bindings instead?`;
  }

  findings.push({
    path,
    level: "medium",
    reason: `expression references value ${valueRepr} on \`${binding}\`, but \`${binding}\`'s choices do not include it (declared values: ${choiceListRepr})${suggestion}`,
  });
}

function formatValue(v: string | number | boolean): string {
  return typeof v === "string" ? `"${v}"` : `\`${String(v)}\``;
}

function summarizeChoices(
  values: ReadonlySet<string | number | boolean>,
): string {
  const arr = Array.from(values);
  // Limit very long lists so the finding stays scannable.
  const MAX = 12;
  if (arr.length <= MAX) return arr.map(formatValue).join(", ");
  const head = arr.slice(0, MAX).map(formatValue).join(", ");
  return `${head}, … (+${arr.length - MAX} more)`;
}
