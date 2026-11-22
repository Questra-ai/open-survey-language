/**
 * Build `EquivalenceEnv` from a reference Program so that
 * an expression comparator can recognize semantic equivalences that are obvious from
 * the surrounding program but invisible to a purely syntactic comparator.
 *
 * Four pieces of context are extracted:
 *
 *   - **Definitional aliases (`defs`).** For every `var` resource whose
 *     expression parses cleanly, we record `name → parsed body`. The
 *     comparator substitutes these on either side, so a golden expression
 *     `CNTMJR.value < 2` (where `CNTMJR := Q1_NEW.length`) and a candidate
 *     expression `Q1_NEW.length < 2` resolve to the same canonical form.
 *     We deliberately skip vars whose expression fails to parse rather
 *     than treating them as opaque strings — substituting an unknown body
 *     would mask real differences.
 *
 *   - **Length lower bounds (`lengthLowerBounds`).** For every `checkbox` /
 *     `rank` input we record an integer minimum that `<name>.length` is
 *     guaranteed to satisfy at any point logic referencing the binding can
 *     run. We use `answer.min` if declared, otherwise default to **1** —
 *     the survey-runtime invariant that a respondent answered the question
 *     before downstream logic fires. This default is more aggressive than
 *     the schema's literal default of 0, but it matches how survey logic
 *     is actually authored: the four sites in tmo-pr-deact that read
 *     `Q1_NEW.length` only execute when Q1_NEW has at least one selection.
 *     Explicit `min: 0` (a truly optional question) gets respected.
 *
 *   - **Single-select bindings (`singleSelectAsks`).** For every `radio`
 *     input, `single` var, and `radio` param we record the binding's
 *     name. The comparator uses this set to fold `Q.contains(N)` onto the
 *     equivalent `Q === N` (the post-`.value`-sugar form of `Q.value === N`),
 *     so the two idioms compare equal. We deliberately do NOT include
 *     `checkbox` / `rank` — for multi-select bindings the equivalence is
 *     unsound (selecting {1, 2} satisfies `Q.contains(1)` but not
 *     `Q === 1`).
 *
 *   - **Single-select upper bounds (`singleSelectUpperBounds`).** For every
 *     `radio` input whose choices are all integer-valued, we record
 *     `name → max(value)`. The comparator uses this to expand `Q >= K`
 *     onto `contains([K..max], Q)` so the bound idiom (`Q.value >= 2`)
 *     and the OR-chain idiom (`Q === 2 || Q === 3 || Q === 4 || Q === 5`)
 *     both land in the same canonical contains shape. We deliberately
 *     skip `radio` inputs whose choices have non-integer values — we
 *     can't form a "K..max" integer range there, and any equivalence
 *     would be unsound. We also skip vars / `param` bindings —
 *     their value space isn't a closed integer range.
 *
 *   - **Anchor-chain whens (`anchorWhens`).** For every named resource
 *     that carries a `when` gate, we record `name → parsed when body`.
 *     This lets the comparator expand the anchor-chain idiom: a
 *     downstream resource gated on
 *     `<anchor>.presented` resolves to the anchor's full predicate, so
 *     `Q22.presented` (chain shape) and `Q14.contains(1)` (verbatim
 *     predicate, the shape a converter from another format tends to produce) compare
 *     equal whenever Q22's gate is exactly `Q14.contains(1)`. Anchors
 *     without a `when` gate are NOT included; cycle protection at
 *     substitution time prevents pathological mutual chains.
 *
 * Anything outside these four categories — for example, expressions inside
 * `forEach` bodies that reference loop-local bindings, or vars whose
 * expressions involve runtime helpers we don't model — is left out of the
 * env. The comparator falls back to its purely-syntactic rules in those
 * cases, which is exactly what we want: better to miss a match than to
 * silently unify two distinct expressions.
 */
import { flattenChoices } from "../shared/choice.ts";
import { type EquivalenceEnv, parseExpressionForDef } from "../expressions.js";
import type { Program, Resource } from "../index.js";

const CHECKBOX_DEFAULT_MIN = 1;

/**
 * Merge two equivalence environments, preferring the first argument on
 * conflict. Used by a comparator to combine the reference program's env with the
 * candidate's: most cross-side equivalences only need the golden's env
 * (defs declared on the golden side fold candidate references), but
 * candidates routinely invent intermediate var aliases of their own
 * (e.g., `PH1_NUM := PH1.count`) that the golden never declared. Including
 * the candidate's defs lets us recognize those.
 *
 * Conflicts (same name, different body) resolve to the FIRST argument —
 * we pass the golden first so the golden's definition wins. A conflicting
 * candidate definition is independently diffed against its golden var,
 * so semantic divergence isn't silently absorbed; the merge just means
 * downstream expression-equivalence checks substitute with the golden's
 * (canonical) body for both sides.
 */
export function mergeEnvs(
  primary: EquivalenceEnv,
  secondary: EquivalenceEnv,
): EquivalenceEnv {
  const defs = new Map(secondary.defs ?? []);
  for (const [k, v] of primary.defs ?? []) defs.set(k, v);
  const lengthLowerBounds = new Map(secondary.lengthLowerBounds ?? []);
  for (const [k, v] of primary.lengthLowerBounds ?? []) {
    lengthLowerBounds.set(k, v);
  }
  const singleSelectAsks = new Set<string>(secondary.singleSelectAsks ?? []);
  for (const k of primary.singleSelectAsks ?? []) singleSelectAsks.add(k);
  const singleSelectUpperBounds = new Map(
    secondary.singleSelectUpperBounds ?? [],
  );
  for (const [k, v] of primary.singleSelectUpperBounds ?? []) {
    singleSelectUpperBounds.set(k, v);
  }
  const multiSelectAsks = new Set<string>(secondary.multiSelectAsks ?? []);
  for (const k of primary.multiSelectAsks ?? []) multiSelectAsks.add(k);
  const anchorWhens = new Map(secondary.anchorWhens ?? []);
  for (const [k, v] of primary.anchorWhens ?? []) anchorWhens.set(k, v);
  const matrixPickOneMemberCode = new Map(
    secondary.matrixPickOneMemberCode ?? [],
  );
  for (const [k, v] of primary.matrixPickOneMemberCode ?? []) {
    matrixPickOneMemberCode.set(k, v);
  }
  const identAliases = new Map(secondary.identAliases ?? []);
  for (const [k, v] of primary.identAliases ?? []) identAliases.set(k, v);
  return {
    defs: defs.size > 0 ? defs : undefined,
    lengthLowerBounds:
      lengthLowerBounds.size > 0 ? lengthLowerBounds : undefined,
    singleSelectAsks: singleSelectAsks.size > 0 ? singleSelectAsks : undefined,
    singleSelectUpperBounds:
      singleSelectUpperBounds.size > 0 ? singleSelectUpperBounds : undefined,
    multiSelectAsks: multiSelectAsks.size > 0 ? multiSelectAsks : undefined,
    anchorWhens: anchorWhens.size > 0 ? anchorWhens : undefined,
    matrixPickOneMemberCode:
      matrixPickOneMemberCode.size > 0 ? matrixPickOneMemberCode : undefined,
    identAliases: identAliases.size > 0 ? identAliases : undefined,
  };
}

/**
 * Build an `EquivalenceEnv` from a `Program`. Walks every top-level
 * resource (and recurses into `forEach` bodies) collecting var defs
 * and checkbox/rank lower bounds.
 */
export function buildEnvFromProgram(program: Program): EquivalenceEnv {
  const defs = new Map<string, ReturnType<typeof parseExpressionForDef>>();
  const lengthLowerBounds = new Map<string, number>();
  const singleSelectAsks = new Set<string>();
  const singleSelectUpperBounds = new Map<string, number>();
  const multiSelectAsks = new Set<string>();
  const anchorWhens = new Map<
    string,
    ReturnType<typeof parseExpressionForDef>
  >();
  const matrixPickOneMemberCode = new Map<string, number>();

  function visit(resource: Resource): void {
    if ("when" in resource && resource.when) {
      const body = parseExpressionForDef(resource.when);
      if (body && "name" in resource && resource.name) {
        anchorWhens.set(resource.name, body);
      }
    }
    switch (resource.kind) {
      case "var": {
        if (
          resource.type !== "single" &&
          resource.type !== "multi" &&
          resource.expression !== undefined
        ) {
          const body = parseExpressionForDef(resource.expression);
          if (body) defs.set(resource.name, body);
        }
        if (resource.type === "single") {
          singleSelectAsks.add(resource.name);
        }
        break;
      }
      case "checkbox":
      case "rank": {
        multiSelectAsks.add(resource.name);
        const min = inferLengthLowerBound(resource);
        if (min !== undefined) lengthLowerBounds.set(resource.name, min);
        break;
      }
      case "radio": {
        singleSelectAsks.add(resource.name);
        const max = inferIntegerUpperBound(resource.choices);
        if (max !== undefined) singleSelectUpperBounds.set(resource.name, max);
        break;
      }
      case "matrix": {
        if (resource.answer?.kind === "pickOne") {
          const colCode = inferSingleMatrixColumnCode(resource.cols);
          if (colCode !== undefined) {
            matrixPickOneMemberCode.set(resource.name, colCode);
          }
        }
        break;
      }
      case "param": {
        if (resource.type === "single") {
          singleSelectAsks.add(resource.name);
        }
        break;
      }
      case "forEach":
      case "group": {
        for (const child of resource.body) visit(child);
        break;
      }
      default:
        break;
    }
  }

  for (const r of program) visit(r);

  return {
    defs: filterDefs(defs),
    lengthLowerBounds:
      lengthLowerBounds.size > 0 ? lengthLowerBounds : undefined,
    singleSelectAsks: singleSelectAsks.size > 0 ? singleSelectAsks : undefined,
    singleSelectUpperBounds:
      singleSelectUpperBounds.size > 0 ? singleSelectUpperBounds : undefined,
    multiSelectAsks: multiSelectAsks.size > 0 ? multiSelectAsks : undefined,
    anchorWhens: filterDefs(anchorWhens),
    matrixPickOneMemberCode:
      matrixPickOneMemberCode.size > 0 ? matrixPickOneMemberCode : undefined,
  };
}

/**
 * When a pickOne matrix has exactly one column, the column's integer code is
 * the only answer a non-empty row can carry — so a row answer-count check
 * and `Q[row] !== code` are interchangeable.
 */
function inferSingleMatrixColumnCode(source: {
  kind: string;
}): number | undefined {
  if (source.kind !== "static") return undefined;
  const staticSource = source as { choices?: Array<{ value?: unknown }> };
  if (
    !Array.isArray(staticSource.choices) ||
    staticSource.choices.length !== 1
  ) {
    return undefined;
  }
  const value = staticSource.choices[0]?.value;
  if (typeof value !== "number" || !Number.isInteger(value)) {
    return undefined;
  }
  return value;
}

/**
 * Extract the max integer choice value from a `radio`'s choices, provided
 * they are a literal list whose every choice (groups opened) has an integer
 * value. Returns `undefined` when the choices come from an expression or
 * when any choice value is non-integer
 * (string codes, booleans, decimals) — we can't form a closed
 * `[K..max]` integer range there, so the bound rule should not fire.
 */
function inferIntegerUpperBound(source: { kind: string }): number | undefined {
  if (source.kind !== "static") return undefined;
  const staticSource = source as { choices?: Array<{ value?: unknown }> };
  if (
    !Array.isArray(staticSource.choices) ||
    staticSource.choices.length === 0
  ) {
    return undefined;
  }
  let max = -Infinity;
  for (const c of flattenChoices(
    staticSource.choices as Array<{ value?: unknown }>,
  )) {
    if (typeof c.value !== "number" || !Number.isInteger(c.value)) {
      return undefined;
    }
    if (c.value > max) max = c.value;
  }
  return max === -Infinity ? undefined : max;
}

/**
 * Extract the integer lower bound for `<name>.length` from a checkbox /
 * rank answer attribute object.
 *
 * Returns `CHECKBOX_DEFAULT_MIN` (1) when `min` is not explicitly set —
 * matching the survey-runtime invariant that downstream logic only fires
 * after the question is answered. An explicit `min: 0` is respected and
 * skipped (we don't claim a lower bound at all in that case).
 */
function inferLengthLowerBound(attrs: { min?: number }): number | undefined {
  if (typeof attrs.min === "number") {
    return attrs.min > 0 ? attrs.min : undefined;
  }
  return CHECKBOX_DEFAULT_MIN;
}

function filterDefs(
  rawDefs: Map<string, ReturnType<typeof parseExpressionForDef>>,
): EquivalenceEnv["defs"] {
  const filtered = new Map<
    string,
    NonNullable<ReturnType<typeof parseExpressionForDef>>
  >();
  for (const [k, v] of rawDefs) {
    if (v !== undefined) filtered.set(k, v);
  }
  return filtered.size > 0 ? filtered : undefined;
}
