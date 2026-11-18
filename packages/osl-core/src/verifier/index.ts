import { expressionMemberIssues } from "../expressions/member-issues.ts";
import { resourceReferenceGraph } from "../resources/references.ts";
/**
 * Deterministic verifier — orchestrates per-kind rules from `RESOURCE_KINDS`.
 *
 * Flow:
 *   1. Pre-scan the program for `terminationReason` / `choiceList`
 *      dictionaries and every named resource — and pre-seed
 *      `scope.declared` with EVERY named resource so forward references
 *      resolve. The runtime resolves identifiers globally (a `quota.bucket.when`
 *      that references an input declared later in document order is valid
 *      because quotas are evaluated at end-of-interview), so the verifier
 *      should match that semantic. Per-kind `verify` methods still re-set
 *      their own name in `scope.declared` (idempotent).
 *   2. Walk the program in document order. For each resource:
 *      a. Validate `ResourceTags` (section / page references).
 *      b. Invoke `RESOURCE_KINDS[r.kind].verify(r, ctx)` if defined.
 *   3. Tally findings by path; produce the triage list.
 *
 * Per-kind rules live next to their schema/types in `src/resources/<kind>.ts`.
 * Add a rule by editing the resource file's `verify` function — no edits
 * here are needed for new kinds.
 */
import {
  getResourceKind,
  type Finding,
  type Program,
  type Resource,
  type Scope,
  type VerifyContext,
} from "../resources/index.ts";
import { resourceTypeEnvironment } from "../expressions/type-environment.ts";
import {
  inferExpressionType,
  valueTypeAssignable,
  formatValueType,
} from "../expressions/value-types.ts";
import { buildResourceScopes } from "../resources/scopes.ts";
import type { ChoiceValue } from "../shared/choice.ts";
import { isNamespacedAnnotationKey } from "../shared/annotations.ts";
import { createTranslationIndex, translatedTexts } from "../translations.ts";
import { referencedFiles } from "../file-references.ts";
import { contentMarkupIssues } from "../shared/content-markup.ts";

import { verifyDynamicResource } from "./dynamic-fields.ts";
import { visitDataType } from "./data-type-checks.ts";
import { checkExpressionScope } from "./expression-checks.ts";
import { checkContentMarkup } from "./content-markup.ts";
import { checkPipeReferences } from "./pipe.ts";
import { checkReachability } from "./reachability.ts";
import type {
  ConfidenceLevel,
  NodeConfidence,
  VerifierResult,
  VerifyOptions,
} from "./types.ts";

export type {
  ConfidenceLevel,
  NodeConfidence,
  VerifierResult,
  VerifyOptions,
} from "./types.ts";

export function verifyProgram(
  program: Program,
  opts: VerifyOptions = {},
): VerifierResult {
  const findings: Finding[] = [];
  const visited = new Set<string>();

  // `session` is a builtin root (see `SESSION_ROOT`); it is not a declared resource.
  const declared = new Map<string, Resource["kind"]>();

  // Pre-scan for program-level dictionaries so `terminate.code` /
  // `fromList.listName` references in any document position resolve. (We
  // intentionally don't require dictionaries to be declared before their
  // first use — they're program-global.) The same scan also pre-seeds
  // `declared` with every named resource so forward expression references
  // (e.g. a `quota` block at the top of the program referencing input
  // questions declared later) match runtime semantics. Genuine typos still
  // surface because the typo'd identifier is not in any of these sets.
  const terminationCodes = new Set<string>();
  const choiceLists = new Set<string>();
  const allNames = new Set<string>();
  const loopBodies = new Map<string, Map<string, Resource["kind"]>>();
  const choiceValues = new Map<string, ReadonlySet<ChoiceValue>>();
  const functions: Scope["functions"] = new Map();
  collectNames(
    program,
    terminationCodes,
    choiceLists,
    allNames,
    declared,
    loopBodies,
    choiceValues,
    functions,
    null,
  );
  const totalRespondents = findTotalRespondents(program);

  const scope: Scope = {
    resourceScopes: buildResourceScopes(program),
    declared,
    terminationCodes,
    choiceLists,
    allNames,
    loopBodies,
    choiceValues,
    functions,
    ...(totalRespondents !== undefined ? { totalRespondents } : {}),
  };

  // Flag duplicate top-level resource names. The runtime resolves
  // identifiers globally, so two named resources sharing a name produce
  // ambiguous binding lookups and unpredictable downstream `expression`
  // resolution. Most often this surfaces when (a) a chunked authoring
  // pass emits overlapping content across segment boundaries, or (b)
  // an authored program has a leftover orphan that collides with a
  // freshly added resource. Either way the program is broken; surface
  // it as `low` so it floats to the top of triage.
  collectDuplicateNameFindings(program, findings, visited);
  for (const finding of resourceReferenceGraph(program).findings) {
    findings.push(finding);
    visited.add(finding.path);
  }

  visitResources(program, "program", scope, findings, visited, opts);

  // File references: every `file("…")` argument must be a string literal
  // whose `${…}` slots, if any, can be enumerated statically.
  for (const finding of referencedFiles(program, opts.translations ?? [])
    .findings) {
    findings.push(finding);
    visited.add(finding.path);
  }

  // Intrinsic flow-reachability checks — flags respondent-facing steps that
  // no respondent path can reach (after an unconditional terminate, inside
  // an unconditional goto's skipped span, or behind a constant-`false`
  // gate). Operates purely on the IR's flow order.
  checkReachability(program, findings, visited);

  // Translations: missing per target locale, orphaned entries, and translated
  // text whose `${...}` references differ from its source.
  for (const finding of createTranslationIndex(
    program,
    opts.translations ?? [],
  ).findings()) {
    findings.push(finding);
    visited.add(finding.path);
  }
  // Translated content in translation files obeys the content markup rule;
  // inline translations are content fields and were checked with the resource.
  for (const entry of translatedTexts(program, opts.translations ?? [])) {
    if (entry.origin !== "file" || !entry.translates?.templated) continue;
    const from = entry.file ? ` in translation file ${entry.file}` : "";
    for (const issue of contentMarkupIssues(entry.text)) {
      findings.push({
        path: entry.path,
        level: "low",
        reason: `${entry.locale} translation of "${entry.field}"${from}: ${issue}`,
      });
      visited.add(entry.path);
    }
  }

  const byPath = new Map<string, Finding[]>();
  for (const f of findings) {
    const list = byPath.get(f.path) ?? [];
    if (
      !list.some(
        (previous) =>
          previous.reason === f.reason && previous.level === f.level,
      )
    )
      list.push(f);
    byPath.set(f.path, list);
  }

  const triage: NodeConfidence[] = [];
  let mediumCount = 0;
  let lowCount = 0;
  for (const [path, fs] of byPath) {
    const hasLow = fs.some((f) => f.level === "low");
    const level: ConfidenceLevel = hasLow ? "low" : "medium";
    if (level === "low") lowCount += 1;
    else mediumCount += 1;
    const relatedPaths = [...new Set(fs.flatMap((f) => f.relatedPaths ?? []))];
    triage.push({
      path,
      level,
      reasons: fs.map((f) => f.reason),
      ...(relatedPaths.length > 0 ? { relatedPaths } : {}),
    });
  }
  triage.sort(triageOrder);

  const totalNodes = visited.size;
  const highCount = totalNodes - byPath.size;

  return { totalNodes, highCount, mediumCount, lowCount, triage };
}

// ---------------------------------------------------------------------------

function triageOrder(a: NodeConfidence, b: NodeConfidence): number {
  const levelOrder = { low: 0, medium: 1, high: 2 } as const;
  const diff = levelOrder[a.level] - levelOrder[b.level];
  if (diff !== 0) return diff;
  return a.path.localeCompare(b.path);
}

function findTotalRespondents(rs: ReadonlyArray<Resource>): number | undefined {
  for (const r of rs) {
    if (r.kind === "metadata" && r.totalRespondents !== undefined) {
      return r.totalRespondents;
    }
  }
  return undefined;
}

/**
 * Walk every named resource (top-level + forEach body) and emit a `low`
 * finding at the second-and-later positions for any name that appears
 * more than once. Names are runtime identifiers; collisions create
 * ambiguous expression resolution and are almost always the result of
 * (a) chunked authoring stitching overlapping chunks, or (b) a leftover
 * orphan resource from an earlier authoring pass colliding with a fresh
 * one. Surfaced at `low` so the path floats to the top of triage.
 *
 * Reserves the first occurrence as "the canonical definition" to avoid
 * marking the legitimate resource as broken; the duplicates carry the
 * finding.
 */
function collectDuplicateNameFindings(
  program: ReadonlyArray<Resource>,
  findings: Finding[],
  visited: Set<string>,
): void {
  const seen = new Map<string, string>();
  const visit = (rs: ReadonlyArray<Resource>, basePath: string): void => {
    rs.forEach((r, i) => {
      const path = `${basePath}[${i}]`;
      if ("name" in r && typeof r.name === "string") {
        const firstPath = seen.get(r.name);
        if (firstPath === undefined) {
          seen.set(r.name, path);
        } else {
          visited.add(path);
          findings.push({
            path,
            level: "low",
            reason: `duplicate top-level resource name "${r.name}" — first declared at \`${firstPath}\`. Rename one of the resources or remove the duplicate; the runtime resolves identifiers globally and a name collision produces ambiguous bindings`,
          });
        }
      }
      if (r.kind === "forEach" || r.kind === "group") {
        visit(r.body, `${path}.body`);
      }
    });
  };
  visit(program, "program");
}

/**
 * Pre-scan the program for program-level dictionaries (`terminationReason`,
 * `choiceList`), the global identifier set (`allNames`), the
 * pre-seeded scope (`declared`, top-level only — see below), and the
 * loop-body name index (`loopBodies`, indexed by enclosing forEach name).
 *
 * `declared` is intentionally NOT seeded with names declared inside a
 * `forEach` body. Loop-body names are LEXICALLY scoped: visible to
 * siblings inside the same body (mounted by the per-resource `verify`
 * methods during the body walk and torn down again when the loop exits)
 * and addressable from outside the loop only via the namespaced form
 * `<loopName>.<bodyName>`. Bare references to a loop-body resource from
 * the outer scope are rejected as undeclared.
 *
 * `allNames` IS still populated from body items so that `goto.target`
 * existence checks work — the runtime can jump to any named resource;
 * it just can't reference it bare in an expression from outside.
 *
 * Loop names themselves (the `forEach` resource name, e.g. `claimsLoop`)
 * are top-level resources and ARE seeded into `declared` like any other
 * top-level kind; that's what makes `claimsLoop.Q1` resolve.
 *
 * `enclosingLoop` is the immediately-enclosing forEach name when
 * recursing, or `null` at the top level.
 */
function collectNames(
  rs: ReadonlyArray<Resource>,
  terminationCodes: Set<string>,
  choiceLists: Set<string>,
  allNames: Set<string>,
  declared: Map<string, Resource["kind"]>,
  loopBodies: Map<string, Map<string, Resource["kind"]>>,
  choiceValues: Map<string, ReadonlySet<ChoiceValue>>,
  functions: Scope["functions"],
  enclosingLoop: string | null,
): void {
  for (const r of rs) {
    if (r.kind === "terminationReason") terminationCodes.add(r.name);
    else if (r.kind === "choiceList") choiceLists.add(r.name);
    else if (r.kind === "function") {
      const params = r.body.flatMap((item) =>
        item.kind === "param" ? [item] : [],
      );
      functions.set(r.name, {
        name: r.name,
        returns: r.returns,
        params,
      });
    }
    if ("name" in r && typeof r.name === "string") {
      allNames.add(r.name);
      if (enclosingLoop === null) {
        // Top-level — pre-seed `declared` so forward references in
        // expressions resolve. Per-kind `verify` methods still call
        // `scope.declared.set(...)`; both sides write the same
        // (name, kind) pair so the post-hoc set is idempotent.
        declared.set(r.name, r.kind);
      } else {
        // Inside a forEach body — index under the enclosing loop name
        // for cross-boundary access checks (`<loop>.<body>` form).
        let bag = loopBodies.get(enclosingLoop);
        if (bag === undefined) {
          bag = new Map<string, Resource["kind"]>();
          loopBodies.set(enclosingLoop, bag);
        }
        bag.set(r.name, r.kind);
      }
      const values = collectChoiceValues(r);
      if (values !== undefined) choiceValues.set(r.name, values);
    }
    if (r.kind === "forEach") {
      collectNames(
        r.body,
        terminationCodes,
        choiceLists,
        allNames,
        declared,
        loopBodies,
        choiceValues,
        functions,
        r.name,
      );
    } else if (r.kind === "group") {
      // Presentation group: child names leak into the same enclosing
      // scope (top-level declared, or the same forEach loopBodies bag).
      collectNames(
        r.body,
        terminationCodes,
        choiceLists,
        allNames,
        declared,
        loopBodies,
        choiceValues,
        functions,
        enclosingLoop,
      );
    }
  }
}

/**
 * Extract the set of declared choice values for a statically-choice-backed
 * resource. Returns `undefined` for resources whose choice set isn't
 * known statically (no `choices` field, or `choices.kind !== 'static'`),
 * so callers can distinguish "no information available" from "choices
 * are statically declared but happen to be empty".
 *
 * Covered kinds:
 *   - `oneOf` / `manyOf` / `orderOf` (Asks with a `choices` ChoiceSource).
 *   - `compute` with `type === 'single' | 'multi'` (the choice-backed
 *     compute shapes carrying per-choice `when` predicates).
 *   - `choiceList` (a top-level reusable list — its `.choices` is a
 *     plain `Choice[]`).
 *   - `sample` (the flat-pool selection — its `.items` is a plain
 *     value-bearing list; sample bindings expose `.value` and `.assigned`
 *     and are referenced by code in expressions).
 *
 * Skipped kinds: `scalar` (primitive input, no choices), `matrix`
 * (rows/cols use a different reference syntax), `cross` (per-attribute
 * leveling, not choice values), `receive` (input widget without a
 * verifier-known choice list), `forEach` / presentation resources (no
 * value semantics).
 */
function collectChoiceValues(
  r: Resource,
): ReadonlySet<ChoiceValue> | undefined {
  if (r.kind === "choiceList") {
    return new Set<ChoiceValue>(r.choices.map((c) => c.value));
  }
  if (r.kind === "sample") {
    return new Set<ChoiceValue>(r.items.map((c) => c.value));
  }
  if (r.kind === "oneOf" || r.kind === "manyOf" || r.kind === "orderOf") {
    if (r.choices.kind === "static") {
      return new Set<ChoiceValue>(r.choices.choices.map((c) => c.value));
    }
    return undefined;
  }
  if (r.kind === "compute") {
    if (r.type === "single" || r.type === "multi") {
      if (r.choices.kind === "static") {
        return new Set<ChoiceValue>(r.choices.choices.map((c) => c.value));
      }
    }
    return undefined;
  }
  return undefined;
}

function visitResources(
  resources: Resource[],
  parentPath: string,
  scope: Scope,
  findings: Finding[],
  visited: Set<string>,
  opts: VerifyOptions,
): void {
  resources.forEach((r, i) => {
    visitResource(r, `${parentPath}[${i}]`, scope, findings, visited, opts);
  });
}

function visitResource(
  resource: Resource,
  path: string,
  scope: Scope,
  findings: Finding[],
  visited: Set<string>,
  opts: VerifyOptions,
): void {
  visited.add(path);
  const resourceScope = scope.resourceScopes?.byPath.get(path);
  if (resourceScope) {
    scope.resourceScope = resourceScope;
    scope.declared = new Map(resourceScope.declared);
  }

  // Declared placement references are checked once by the shared relationship graph.

  const spec = getResourceKind(resource.kind);
  if (!spec) {
    // Fallback: a kind with no verify rule but a name still gets recorded
    // in scope so downstream resources can reference it.
    if ("name" in resource && typeof resource.name === "string") {
      scope.declared.set(resource.name, resource.kind);
    }
    return;
  }

  const ctx: VerifyContext = {
    scope,
    findings,
    visited,
    path,
    emit(finding) {
      findings.push(finding);
    },
    visit(p) {
      visited.add(p);
    },
    checkExpressionScope(expr, p, extra, expectedFunctionReturn) {
      checkExpressionScope(expr, p, scope, findings, extra, {
        ...opts,
        ...(expectedFunctionReturn !== undefined
          ? { expectedFunctionReturn }
          : {}),
      });
    },
    expressionType(expr, locals, implicitParameterType) {
      if (!scope.resourceScopes || !scope.resourceScope) return "any";
      const env = resourceTypeEnvironment(
        scope.resourceScopes,
        scope.resourceScope,
      );
      return inferExpressionType(expr, {
        ...env,
        call: (name, args) =>
          scope.functions.get(name)?.returns ?? env.call(name, args),
        locals,
        implicitParameterType,
      });
    },
    checkExpressionType(expr, p, expected, locals, implicitParameterType) {
      if (!scope.resourceScopes || !scope.resourceScope) return;
      const env = resourceTypeEnvironment(
        scope.resourceScopes,
        scope.resourceScope,
      );
      if (
        !findings.some(
          (f) => f.path === p && f.reason.includes("does not expose"),
        )
      )
        for (const member of expressionMemberIssues(expr, {
          ...env,
          locals,
          implicitParameterType,
        }))
          findings.push({
            path: p,
            level: "low",
            reason: `expression object does not expose member "${member}"`,
          });
      const actual = inferExpressionType(expr, {
        ...env,
        locals,
        implicitParameterType,
        call: (name, args) => {
          const fn = scope.functions.get(name);
          if (!fn) return env.call(name, args);
          args.forEach((type, i) => {
            const param =
              fn.params[i] ??
              (fn.params.at(-1)?.variadic ? fn.params.at(-1) : undefined);
            if (param && !valueTypeAssignable(type, param.type))
              findings.push({
                path: p,
                level: "low",
                reason: `argument ${i + 1} of ${name} produces ${formatValueType(type)} but expects ${formatValueType(param.type)}`,
              });
          });
          return fn.returns;
        },
      });
      if (!valueTypeAssignable(actual, expected))
        findings.push({
          path: p,
          level: "low",
          reason: `expression produces ${formatValueType(actual)} but this field expects ${formatValueType(expected)}`,
        });
    },
    checkPipeReferences(content, p) {
      checkPipeReferences(content, p, scope, findings, opts);
    },
    checkContentMarkup(content, p) {
      checkContentMarkup(content, p, findings);
    },
    visitDataType(type, p, selfRefName, choicePredicate) {
      visitDataType(
        type,
        p,
        {
          scope,
          findings,
          visited,
          ...opts,
        },
        selfRefName,
        choicePredicate,
      );
    },
    visitResources(rs, parentPath) {
      visitResources(rs, parentPath, scope, findings, visited, opts);
    },
  };

  // Cast through unknown — the spec.verify is parameterized over the
  // discriminated subtype, but at the dispatch site we have a generic
  // `Resource`. The runtime guarantee is that spec.kind === resource.kind,
  // which TS can't narrow through the registry lookup.
  if (spec.verify)
    (spec.verify as (r: Resource, ctx: VerifyContext) => void)(resource, ctx);
  else if ("name" in resource) scope.declared.set(resource.name, resource.kind);
  // Composition hooks recurse; restore this resource’s lexical view for its own fields.
  if (resourceScope) {
    scope.resourceScope = resourceScope;
    scope.declared = new Map(resourceScope.declared);
  }
  verifyDynamicResource(resource, ctx);
  verifyAnnotationKeys(resource, path, findings, visited);
}

/**
 * Annotations are opaque: values are never inspected and unknown keys are
 * valid. The only check is advisory, on the documented key convention.
 */
function verifyAnnotationKeys(
  resource: Resource,
  path: string,
  findings: Finding[],
  visited: Set<string>,
): void {
  for (const key of Object.keys(resource.annotations ?? {})) {
    if (isNamespacedAnnotationKey(key)) continue;
    const keyPath = `${path}.annotations[${JSON.stringify(key)}]`;
    visited.add(keyPath);
    findings.push({
      path: keyPath,
      level: "medium",
      reason: `annotation key ${JSON.stringify(key)} is not namespaced; the convention is namespace/name, for example "ui/component". The annotation is still valid and preserved`,
    });
  }
}
