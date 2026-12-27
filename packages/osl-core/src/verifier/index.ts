import {
  expressionMemberIssues,
  type MemberIssue,
} from "../expressions/member-issues.ts";
/**
 * Deterministic verifier — orchestrates per-kind rules from `RESOURCE_KINDS`.
 *
 * Flow:
 *   1. Pre-scan the program for `outcome` / `choiceList`
 *      dictionaries and every named resource — and pre-seed
 *      `scope.declared` with EVERY named resource so forward references
 *      resolve. The runtime resolves identifiers globally (a `quota.bucket.when`
 *      that references an input declared later in document order is valid
 *      because quotas are evaluated at end-of-interview), so the verifier
 *      should match that semantic. Per-kind `verify` methods still re-set
 *      their own name in `scope.declared` (idempotent).
 *   2. Walk the program in document order. For each resource:
 *      a. Validate `ElementFields` (`when`).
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
  unionType,
  type ValueType,
} from "../expressions/value-types.ts";
import { quotaTargets } from "../quota-targets.ts";
import { buildResourceScopes } from "../resources/scopes.ts";
import { hasNestedBody } from "../resources/nested-body.ts";
import { flattenChoices, type ChoiceValue } from "../shared/choice.ts";
import type { OutcomeResource } from "../resources/outcome.ts";
import {
  OSL_ANNOTATION_KEYS,
  isDefinedAnnotationKey,
  isNamespacedAnnotationKey,
  isReservedAnnotationKey,
} from "../shared/annotations.ts";
import { createTranslationIndex, translatedTexts } from "../translations.ts";
import { referencedFiles } from "../file-references.ts";
import { contentMarkupIssues } from "../shared/content-markup.ts";

import { verifyDynamicResource } from "./dynamic-fields.ts";
import { visitDataType } from "./data-type-checks.ts";
import { checkExpressionScope } from "./expression-checks.ts";
import { conditionFieldIssue } from "./argument-types.ts";
import { parseExpression } from "../expressions/parse.ts";
import { checkContentMarkup } from "./content-markup.ts";
import { checkPipeReferences } from "./pipe.ts";
import { undeclaredRowColumn } from "./table-columns.ts";
import { checkReachability } from "./reachability.ts";
import { checkNarrowing } from "./narrowing.ts";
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

  // Pre-scan for program-level dictionaries so `terminate.outcome` references,
  // a choice's included, resolve in any document position. (We
  // intentionally don't require dictionaries to be declared before their
  // first use — they're program-global.) The same scan also pre-seeds
  // `declared` with every named resource so forward expression references
  // (e.g. a `quota` block at the top of the program referencing input
  // questions declared later) match runtime semantics. Genuine typos still
  // surface because the typo'd identifier is not in any of these sets.
  const outcomes = new Map<string, OutcomeResource>();
  const allNames = new Set<string>();
  const choiceValues = new Map<string, ReadonlySet<ChoiceValue>>();
  collectNames(program, outcomes, allNames, declared, choiceValues, false);

  const resourceScopes = buildResourceScopes(program);
  const scope: Scope = {
    resourceScopes,
    quotaLimitProblems: quotaTargets(resourceScopes).problems,
    declared,
    outcomes,
    allNames,
    choiceValues,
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
  collectExtraMetadataFindings(program, findings, visited);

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
  // an unconditional skip's skipped span, or behind a constant-`false`
  // gate). Operates purely on the IR's flow order.
  checkReachability(program, findings, visited);

  // Conditions the routing before them already decides: a `when`, a
  // validation rule, or a skip's or terminate's `when` that is true (or
  // false) for everyone who reaches it.
  checkNarrowing(program, findings, visited);

  // Translations: missing per target locale, orphaned entries, and translated
  // text whose `${...}` references differ from its source.
  for (const finding of createTranslationIndex(
    program,
    opts.translations ?? [],
  ).findings()) {
    findings.push(finding);
    visited.add(finding.path);
  }
  // Translated content in translation files obeys the content markup rule.
  for (const entry of translatedTexts(program, opts.translations ?? [])) {
    if (!entry.translates?.templated) continue;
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

  // Findings are grouped by path; a finding with its own code is reported
  // apart from the others at that path.
  const byPath = new Map<string, Finding[]>();
  for (const f of findings) {
    const key = f.code === undefined ? f.path : `${f.path}\u0000${f.code}`;
    const list = byPath.get(key) ?? [];
    if (
      !list.some(
        (previous) =>
          previous.reason === f.reason && previous.level === f.level,
      )
    )
      list.push(f);
    byPath.set(key, list);
  }

  const triage: NodeConfidence[] = [];
  // The counts are of paths: a path with any low finding is low.
  const levelOf = new Map<string, ConfidenceLevel>();
  for (const fs of byPath.values()) {
    const path = fs[0]!.path;
    const code = fs[0]!.code;
    const hasLow = fs.some((f) => f.level === "low");
    const level: ConfidenceLevel = hasLow ? "low" : "medium";
    if (levelOf.get(path) !== "low") levelOf.set(path, level);
    const relatedPaths = [...new Set(fs.flatMap((f) => f.relatedPaths ?? []))];
    triage.push({
      path,
      level,
      reasons: fs.map((f) => f.reason),
      ...(code !== undefined ? { code } : {}),
      ...(relatedPaths.length > 0 ? { relatedPaths } : {}),
    });
  }
  triage.sort(triageOrder);

  const totalNodes = visited.size;
  const levels = [...levelOf.values()];
  const lowCount = levels.filter((level) => level === "low").length;
  const mediumCount = levels.length - lowCount;
  const highCount = totalNodes - levelOf.size;

  return { totalNodes, highCount, mediumCount, lowCount, triage };
}

// ---------------------------------------------------------------------------

/**
 * The hint for a number where only a whole number is taken, such as the
 * `default` of a question with `integer = true`: `round(…)` gives one.
 */
function wholeNumberHint(actual: ValueType, expected: ValueType): string {
  const whole = (type: ValueType): ValueType =>
    type === "number"
      ? "integer"
      : typeof type === "object" && type.type === "union"
        ? unionType(...type.options.map(whole))
        : type;
  const rounded = whole(actual);
  return JSON.stringify(rounded) !== JSON.stringify(actual) &&
    valueTypeAssignable(rounded, expected)
    ? ". Only a whole number fits: give one with `round(…)`, as in `round(price.value * seats.value)`"
    : "";
}

function triageOrder(a: NodeConfidence, b: NodeConfidence): number {
  const levelOrder = { low: 0, medium: 1, high: 2 } as const;
  const diff = levelOrder[a.level] - levelOrder[b.level];
  if (diff !== 0) return diff;
  return (
    a.path.localeCompare(b.path) || (a.code ?? "").localeCompare(b.code ?? "")
  );
}

/**
 * Walk every named resource (top-level and nested bodies) and emit a `low`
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
      if (hasNestedBody(r)) visit(r.body, `${path}.body`);
    });
  };
  visit(program, "program");
}

/**
 * A survey has at most one `metadata` block: its name and source locale are
 * read from one place. Every block after the first carries a `low` finding;
 * the first stays the survey's metadata. Only the top level is walked, since
 * a `metadata` nested in another element is already refused there.
 */
function collectExtraMetadataFindings(
  program: ReadonlyArray<Resource>,
  findings: Finding[],
  visited: Set<string>,
): void {
  let seen = false;
  program.forEach((r, i) => {
    if (r.kind !== "metadata") return;
    if (!seen) {
      seen = true;
      return;
    }
    const path = `program[${i}]`;
    visited.add(path);
    findings.push({
      path,
      level: "low",
      reason:
        "a survey has one metadata block and this is another. Remove this block, or move its fields into the first",
    });
  });
}

/**
 * Pre-scan the program for program-level dictionaries (`outcome`,
 * `choiceList`), the global identifier set (`allNames`) and the pre-seeded
 * scope (`declared`, outside loops only — see below).
 *
 * `declared` is intentionally NOT seeded with names declared inside a
 * `forEach` body. Loop-body names are LEXICALLY scoped: visible to
 * siblings inside the same body (mounted by the per-resource `verify`
 * methods during the body walk and torn down again when the loop exits).
 * From outside, a body element is read through a pass of the loop
 * (`<loop>[0].<name>`), never bare.
 *
 * `allNames` IS still populated from body items so that `skip.to`
 * existence checks work.
 *
 * Names nested in a `page` or `group` belong to the enclosing scope.
 */
function collectNames(
  rs: ReadonlyArray<Resource>,
  outcomes: Map<string, OutcomeResource>,
  allNames: Set<string>,
  declared: Map<string, Resource["kind"]>,
  choiceValues: Map<string, ReadonlySet<ChoiceValue>>,
  inLoop: boolean,
): void {
  for (const r of rs) {
    if (r.kind === "outcome") outcomes.set(r.name, r);
    if ("name" in r && typeof r.name === "string") {
      allNames.add(r.name);
      // Outside loops, pre-seed `declared` so forward references in
      // expressions resolve. Per-kind `verify` methods still call
      // `scope.declared.set(...)`; both sides write the same (name, kind)
      // pair so the post-hoc set is idempotent.
      if (!inLoop) declared.set(r.name, r.kind);
      const values = collectChoiceValues(r);
      if (values !== undefined) choiceValues.set(r.name, values);
    }
    if (hasNestedBody(r))
      collectNames(
        r.body,
        outcomes,
        allNames,
        declared,
        choiceValues,
        inLoop || r.kind === "forEach",
      );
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
 *   - `radio` / `checkbox` / `rank` (questions with a literal `choices` list,
 *     groups included).
 *   - `var` and `param` that declare `choices` (labels for their values).
 *   - `choiceList` (a top-level reusable list of choices and groups).
 *
 * Skipped kinds: the typed inputs (no choices), the grids (rows and
 * columns are read by key, not compared as values), `forEach` /
 * presentation resources (no value semantics).
 */
function collectChoiceValues(
  r: Resource,
): ReadonlySet<ChoiceValue> | undefined {
  if (r.kind === "choiceList") {
    return new Set<ChoiceValue>(flattenChoices(r.choices).map((c) => c.value));
  }
  if (r.kind === "radio" || r.kind === "checkbox" || r.kind === "rank") {
    if (r.choices.kind === "static") {
      return new Set<ChoiceValue>(
        flattenChoices(r.choices.choices).map((c) => c.value),
      );
    }
    return undefined;
  }
  if (r.kind === "var" || r.kind === "param") {
    return r.choices === undefined
      ? undefined
      : new Set<ChoiceValue>(r.choices.map((c) => c.value));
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
  const elementWhen = scope.elementWhen;
  scope.elementWhen =
    "when" in resource && typeof resource.when === "string"
      ? resource.when
      : undefined;
  const resourceScope = scope.resourceScopes?.byPath.get(path);
  if (resourceScope) {
    scope.resourceScope = resourceScope;
    scope.declared = new Map(resourceScope.declared);
  }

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
    checkExpressionScope(expr, p, extra, condition) {
      checkExpressionScope(expr, p, scope, findings, extra, {
        ...opts,
        ...(condition ? { root: "condition" as const } : {}),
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
        locals,
        implicitParameterType,
      });
    },
    checkExpressionType(
      expr,
      p,
      expected,
      locals,
      implicitParameterType,
      condition,
    ) {
      if (!scope.resourceScopes || !scope.resourceScope) return;
      const env = resourceTypeEnvironment(
        scope.resourceScopes,
        scope.resourceScope,
        undefined,
        { wholeNumbers: true },
      );
      if (
        !findings.some(
          (f) => f.path === p && f.reason.includes("does not expose"),
        )
      )
        for (const { member, tables, plain, list } of expressionMemberIssues(
          expr,
          {
            // A row of a table that declares its columns has only those.
            ...resourceTypeEnvironment(
              scope.resourceScopes,
              scope.resourceScope,
              undefined,
              { tableRows: true, wholeNumbers: true },
            ),
            locals,
            implicitParameterType,
          },
        )) {
          // The scope check already warns of a list read straight from an
          // element, `Q1.selected.label`; this finding takes its place.
          const warned = list
            ? findings.findIndex(
                (f) =>
                  f.path === p &&
                  f.reason.startsWith(
                    `member chain "${list.written}.${member}" broadcasts`,
                  ),
              )
            : -1;
          if (warned >= 0) findings.splice(warned, 1);
          findings.push({
            path: p,
            // Some hosts read a field of a list from each of its entries. Where
            // the entries have the field, that reading has a meaning.
            level: list?.entries ? "medium" : "low",
            reason:
              (list && listMemberReason(member, list)) ??
              undeclaredRowColumn(member, tables, scope) ??
              (plain === undefined
                ? undefined
                : `a value that is ${plain} does not expose member "${member}": only a record has fields`) ??
              `expression object does not expose member "${member}"`,
          });
        }
      const actual = inferExpressionType(expr, {
        ...env,
        locals,
        implicitParameterType,
      });
      // A condition field reads its whole as true or false: a value of
      // another known type, null included, is reported with the explicit
      // test to write.
      if (condition) {
        const parsed = parseExpression(expr, { preserveComputedKeys: true });
        const issue = parsed.ok
          ? conditionFieldIssue(parsed.node, actual)
          : undefined;
        if (issue) findings.push({ path: p, level: "low", reason: issue });
      } else if (!valueTypeAssignable(actual, expected))
        findings.push({
          path: p,
          level: "low",
          reason: `expression produces ${formatValueType(actual)} but this field expects ${formatValueType(expected)}${/^-?[\d.]+$/.test(expr.trim()) ? "" : wholeNumberHint(actual, expected)}`,
        });
    },
    checkPipeReferences(content, p) {
      checkPipeReferences(content, p, scope, findings, opts);
    },
    checkContentMarkup(content, p) {
      checkContentMarkup(content, p, findings);
    },
    visitDataType(type, p, selfRefName) {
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
  scope.elementWhen =
    "when" in resource && typeof resource.when === "string"
      ? resource.when
      : undefined;
  verifyDynamicResource(resource, ctx);
  verifyAnnotationKeys(resource, path, findings, visited);
  scope.elementWhen = elementWhen;
}

/**
 * An element has an input mask or a rule about the answer (`format`,
 * `pattern`), never both: a mask only helps a respondent type, so it can let
 * a respondent type what the rule refuses. On a grid or list the fields apply
 * to each cell or entry, so the same holds there.
 */
function verifyMaskWithoutRule(
  resource: Resource,
  path: string,
  findings: Finding[],
  visited: Set<string>,
): void {
  if (!Object.hasOwn(resource.annotations ?? {}, "osl/mask")) return;
  const fields = resource as { format?: unknown; pattern?: unknown };
  const rules = (["format", "pattern"] as const).filter(
    (field) => fields[field] !== undefined,
  );
  if (rules.length === 0) return;
  const named = rules.join(" and ");
  const keyPath = `${path}.annotations["osl/mask"]`;
  visited.add(keyPath);
  findings.push({
    path: keyPath,
    level: "low",
    reason: `an element has "osl/mask" or a rule about the answer, not both: a mask only helps a respondent type and never checks the answer, so it can let a respondent type what ${named} ${rules.length === 1 ? "refuses" : "refuse"}. Keep one: ${named} if the answer must take that form, "osl/mask" if it only helps typing`,
  });
}

/**
 * Only annotation keys are checked; values are never inspected. A key in the
 * reserved `osl/` namespace must be one the specification defines, so a typo
 * is not silently ignored. Keys in every other namespace are valid; a key
 * without a namespace is valid with an advisory warning.
 */
function verifyAnnotationKeys(
  resource: Resource,
  path: string,
  findings: Finding[],
  visited: Set<string>,
): void {
  verifyMaskWithoutRule(resource, path, findings, visited);
  for (const key of Object.keys(resource.annotations ?? {})) {
    if (isDefinedAnnotationKey(key)) continue;
    const keyPath = `${path}.annotations[${JSON.stringify(key)}]`;
    if (isReservedAnnotationKey(key)) {
      visited.add(keyPath);
      findings.push({
        path: keyPath,
        level: "low",
        reason: `annotation key ${JSON.stringify(key)} is not defined: the osl/ namespace is reserved for the keys the specification defines (${Object.keys(OSL_ANNOTATION_KEYS).join(", ")}). Use one of them, or a namespace of your own`,
      });
      continue;
    }
    if (isNamespacedAnnotationKey(key)) continue;
    visited.add(keyPath);
    findings.push({
      path: keyPath,
      level: "medium",
      reason: `annotation key ${JSON.stringify(key)} is not namespaced; the convention is namespace/name, for example "ui/component". The annotation is still valid and preserved`,
    });
  }
}

/** A field read from a list, with the ways to read it from the list's entries where they have it. */
function listMemberReason(
  member: string,
  { written, entries }: NonNullable<MemberIssue["list"]>,
): string {
  const wrong = `${written === undefined ? "a value that is a list" : `\`${written}\` is a list, which`} does not expose member "${member}": only a record has fields`;
  if (!entries) return wrong;
  if (written === undefined)
    return `${wrong}. Read it from one entry of the list, or from each with a \`for\``;
  return `${wrong}. Read it from one entry, as \`${written}[0].${member}\`, or from each, as \`[for it in ${written} : it.${member}]\``;
}
