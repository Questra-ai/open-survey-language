/**
 * Expression scope check — verifies every identifier referenced in an
 * expression is in scope, and every member access uses a property the
 * resource kind exposes.
 *
 * Driven by three registries:
 *   - `EXPRESSION_MEMBERS` (which members exist + which kinds expose them).
 *   - `STANDARD_FUNCTIONS` (callable helpers, their arity, keyword and
 *     pattern arguments).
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
  sessionReadIssue,
  STANDARD_FUNCTIONS,
  SURVEY_GLOBALS,
  type Node,
} from "../expressions/index.ts";
import { withTextSlots } from "../expressions/text-slots.ts";
import type { Finding, Scope } from "../resources/registry.ts";
import { isQuotaCell } from "../resources/quota.ts";
import { isCustomOutput } from "../resources/custom.ts";
import { memberAvailableOn } from "../resources/definition.ts";
import { getResourceKind } from "../resources/index.ts";
import { checkTableColumnReferences } from "./table-columns.ts";
import { checkArgumentTypes } from "./argument-types.ts";
import { checkValuesNeverHeld } from "./values-never-held.ts";
import { checkFunctionCalls } from "./function-calls.ts";
import { scopeHasName, scopeLookupKind } from "./scope.ts";
import { checkLoopIndexes } from "./loop-index.ts";
import { elementReadReason, elementReads } from "./element-reads.ts";
import { resolveScopedName } from "./scope.ts";
import { nameDifferingInCase } from "../resources/scopes.ts";
import { resourceTypeEnvironment } from "../expressions/type-environment.ts";

/**
 * Always-in-scope names: the literal keywords. Joined with the function and
 * global registries below.
 */
const KEYWORD_BUILTINS: ReadonlyArray<string> = ["true", "false", "null"];

const BUILTIN_IDENTIFIERS: ReadonlySet<string> = new Set<string>([
  ...KEYWORD_BUILTINS,
  ...STANDARD_FUNCTIONS.map((f) => f.name),
  ...SURVEY_GLOBALS,
]);

type ExpressionScopeOptions = {
  undeclaredIdentifierLevel?: Finding["level"];
  arrayBindingScalarComparisonLevel?: Finding["level"];
  /**
   * How the whole is read, when not as a field that may read it either way:
   * `piped` for a `${…}` slot of content, whose whole is a value; `test` for
   * the condition of an `%{if …}` directive, the test of a conditional;
   * `condition` for a condition field such as `when`, whose whole is checked
   * with its type.
   */
  root?: "piped" | "test" | "condition";
  /** Set when the loop indexes of the whole text are checked as one. */
  loopIndexesChecked?: boolean;
};

export function isBuiltin(id: string): boolean {
  return BUILTIN_IDENTIFIERS.has(id);
}

/**
 * Returns true when `expr` references the identifier `name` as the root
 * of any reference chain (bare `name`, `name.member`, etc.). Used by the
 * choice-level self-reference check to catch a choice's `when` expressions
 * that gate visibility on the parent question's own answer — a chicken-and-egg
 * condition: the parent has no data yet when its options are shown.
 */
export function expressionMentionsIdentifier(
  expr: string,
  name: string,
): boolean {
  const parsed = parseExpression(expr, { preserveComputedKeys: true });
  if (!parsed.ok) return false;
  return collectReferences(withTextSlots(parsed.node)).some(
    (r) => r.root === name,
  );
}

export function checkExpressionScope(
  expr: string,
  path: string,
  scope: Scope,
  findings: Finding[],
  /**
   * Extra identifiers that are in scope for this expression but NOT in the
   * program-wide declared registry, such as a predicate's implicit parameter,
   * so they do not produce a spurious "undeclared identifier" finding.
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
  // Text within the expression reads what its slots read.
  const node = withTextSlots(parsed.node);
  checkChoiceValueReferences(node, path, scope, findings);
  checkTableColumnReferences(node, path, scope, findings);
  checkFunctionCalls(node, path, findings);
  checkArrayBindingScalarComparison(
    node,
    path,
    scope,
    findings,
    opts.arrayBindingScalarComparisonLevel,
    extraBuiltins,
  );
  // Two-axis check: (a) every root identifier is in scope; (b) every
  // member access on a name uses a field that the resource's kind
  // exposes (`.presented` / `.value` / `.answered`).
  if (!opts.loopIndexesChecked)
    checkLoopIndexes(expr, path, scope, findings, extraBuiltins);
  checkElementReads(node, path, scope, findings, extraBuiltins);
  if (scope.resourceScopes && scope.resourceScope) {
    // The type checks read the cells of a table that declares its columns.
    const env = resourceTypeEnvironment(
      scope.resourceScopes,
      scope.resourceScope,
      undefined,
      { tableRows: true, wholeNumbers: true },
    );
    checkArgumentTypes(
      node,
      path,
      env,
      findings,
      extraBuiltins,
      opts.root ?? "field",
    );
    checkValuesNeverHeld(
      node,
      path,
      env,
      (name) => {
        const resolved = resolveScopedName(scope, name);
        const resource =
          resolved === undefined
            ? undefined
            : scope.resourceScopes?.resources.get(resolved);
        if (resource?.kind !== "var") return undefined;
        const read = parseExpression(resource.expression);
        return read.ok ? read.node : undefined;
      },
      findings,
      extraBuiltins,
    );
  }
  const refs = collectReferences(
    node,
    (name) => scopeLookupKind(scope, name) === "forEach",
  );
  for (const ref of refs) {
    if (ref.root === SESSION_ROOT) {
      const issue = sessionReadIssue(
        ref.members ??
          (ref.member === null
            ? []
            : [
                ref.member,
                ...(ref.trailingMember === undefined
                  ? []
                  : [ref.trailingMember]),
              ]),
      );
      if (issue) findings.push({ path, level: "low", reason: issue });
      continue;
    }
    if (isBuiltin(ref.root)) continue;
    if (extraBuiltins && extraBuiltins.has(ref.root)) continue;
    if (!scopeHasName(scope, ref.root)) {
      const other = nameDifferingInCase(scope, ref.root);
      findings.push({
        path,
        level: opts.undeclaredIdentifierLevel ?? "medium",
        reason:
          `expression references undeclared identifier "${ref.root}"` +
          (other === undefined
            ? ""
            : `; names are case-sensitive, and "${other}" is declared`),
      });
      continue;
    }
    if (ref.member !== null) {
      const kind = scopeLookupKind(scope, ref.root);
      if (kind === undefined) continue;
      // A loop is the list of its passes. Inside its body, `<loop>.item`
      // and `<loop>.index` are the current pass; anywhere, a pass is read by
      // index (`<loop>[0]`) or with a `for` over the list.
      if (kind === "forEach") {
        if (ref.member === "item" || ref.member === "index") {
          if (!scope.enclosingLoops?.has(ref.root))
            findings.push({
              path,
              level: "low",
              reason: `\`${ref.root}.${ref.member}\` is only valid inside the body of forEach "${ref.root}", where it means the current pass; elsewhere read a pass by index (\`${ref.root}[0].${ref.member}\`) or iterate with \`[for pass in ${ref.root} : pass.${ref.member}]\``,
            });
        } else
          findings.push({
            path,
            level: "low",
            reason: `forEach "${ref.root}" has no member "${ref.member}": it is the list of its passes. Read a pass by index (\`${ref.root}[0].${ref.member}\`) or iterate with \`[for pass in ${ref.root} : pass.${ref.member}]\``,
          });
        continue;
      }

      // Quota cells are read by name: `<quota>.<cell>.full`. Their shape is
      // typed by the quota's output contract.
      if (kind === "quota") {
        const quota = scope.resourceScopes?.resources.get(ref.root);
        if (quota?.kind === "quota" && isQuotaCell(quota, ref.member)) continue;
      }

      // A custom element exposes exactly the outputs it declares, typed by
      // their schemas, beside its built-in members (`answered`, `presented`,
      // `elapsedSeconds`).
      if (kind === "custom") {
        const custom = scope.resourceScopes?.resources.get(ref.root);
        if (custom?.kind !== "custom" || isCustomOutput(custom, ref.member))
          continue;
        if (!resourceKindExposesMember("custom", ref.member)) {
          findings.push({
            path,
            level: "low",
            reason: `expression references "${ref.root}.${ref.member}" but custom "${ref.root}" declares no output "${ref.member}"`,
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
      } else {
        const resource = scope.resourceScopes?.resources.get(ref.root);
        const available =
          resource?.kind === kind
            ? memberAvailableOn(getResourceKind(kind), resource, ref.member)
            : undefined;
        if (typeof available === "object")
          findings.push({
            path,
            level: "low",
            reason: `expression references "${ref.root}.${ref.member}" but ${kind} "${ref.root}" does not expose ".${ref.member}": ${available.unavailable}`,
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

/** An element's name is not its answer; see `./element-reads.ts`. */
function checkElementReads(
  node: Node,
  path: string,
  scope: Scope,
  findings: Finding[],
  locals?: ReadonlySet<string>,
): void {
  const seen = new Set<string>();
  for (const read of elementReads(node, {
    locals,
    lookup(name) {
      const resolved = resolveScopedName(scope, name);
      return {
        kind: resolved === undefined ? undefined : scope.declared.get(resolved),
        resource:
          resolved === undefined
            ? undefined
            : scope.resourceScopes?.resources.get(resolved),
      };
    },
    env:
      scope.resourceScopes && scope.resourceScope
        ? resourceTypeEnvironment(scope.resourceScopes, scope.resourceScope)
        : undefined,
  })) {
    const reason = elementReadReason(read);
    if (seen.has(reason)) continue;
    seen.add(reason);
    findings.push({ path, level: "low", reason });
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
 * The `trailingMember` is consumed by the array-broadcast check.
 */
function collectReferences(
  node: Node,
  isLoop: (name: string) => boolean = () => false,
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
        // A pass of a loop read by index (`<loop>[i]…`): the loop is the
        // reference; the index and the rest of the chain are checked by
        // `checkLoopIndexes` and the pass's type.
        let first: Node = n;
        while (first.t === "member" && first.obj.t === "member")
          first = first.obj;
        if (
          first.t === "member" &&
          first.computed &&
          first.obj.t === "ident" &&
          !isLocal(first.obj.name) &&
          isLoop(first.obj.name)
        ) {
          out.push({ root: first.obj.name, member: null });
          for (let m: Node = n; m.t === "member"; m = m.obj)
            if (m.computedKey) visit(m.computedKey);
          return;
        }
        const members: string[] = [];
        let root: Node = n;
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
        // A callee names a function, never an element: `checkFunctionCalls`
        // reports one that is not registered.
        if (n.callee.t !== "ident") visit(n.callee);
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
        for (const [key, v] of n.entries) {
          // An inline terminate's outcome is a reference to an outcome,
          // checked as one with the list it is written in.
          if (key === "terminate" && v.t === "obj") {
            for (const [field, inner] of v.entries)
              if (field !== "outcome" || inner.t !== "ident") visit(inner);
          } else visit(v);
        }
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
 * Detect expressions that compare an answer `X.value` with a literal `V`
 * that is not one of `X`'s declared choice values: the value is written
 * against the wrong question (`contains(S6.value, 5)` when 5 is a choice of
 * S5). When the value is declared on another element, the finding names it.
 *
 * Only fires when:
 *   - `X` is a statically-choice-backed resource (its choice set is
 *     known at verify time — `radio` / `checkbox` / `rank` / `var`
 *     with `static` choices, or `choiceList`).
 *   - `V` is a literal (number / string / boolean), not a computed
 *     expression — runtime values can't be checked.
 *
 * Patterns detected, each also with the operands swapped:
 *   - `contains(X.value, V)`: membership.
 *   - `X.value == V`, `X.value != V` and the strict variants: equality.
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
 * a binding whose value is an ARRAY (`checkbox`, `rank`). The idiom for
 * array-valued answers is `contains(Q.value, v)` / `!contains(Q.value, v)`,
 * not `Q.value == v` / `Q.value != v` (which compares the entire array to a
 * scalar literal instead of testing membership).
 *
 * Shapes probed: `X.value == V`, its strict and negated variants, and the
 * symmetric `V == X.value`.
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
  if (kind !== "checkbox" && kind !== "rank") return;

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
    ? `!contains(${binding}.value, ${litRepr})`
    : `contains(${binding}.value, ${litRepr})`;
  const kindLabel = kind === "checkbox" ? "multi-select" : "ranked";

  findings.push({
    path,
    level,
    reason: `expression compares \`${binding}.value\` (a ${kindLabel} \`${kind}\` binding — its value is an array) against scalar literal ${litRepr}; this compares the whole array, not membership. Use \`${rewrite}\` for a question-level membership test; to filter choices, compare the current choice's value instead`,
  });
}

/**
 * If `n` reads an answer, `X.value`, return `X`; otherwise `undefined`.
 * A name on its own is not an answer (see `./element-reads.ts`), and deeper
 * member chains, indexing and calls are not interpreted.
 */
function extractBindingRoot(n: Node): string | undefined {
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
