/**
 * Data-type recursion — walks an input resource's answer shape (choices, or
 * a grid's rows and columns) and verifies its choices and groups, choice
 * conditions and choice-level terminate outcomes.
 *
 * Driven from each input-resource kind's `verify` rule, which constructs
 * a synthetic `DataType` from its top-level fields.
 */
import {
  flattenChoices,
  isChoiceGroup,
  type Choice,
  type ChoiceGroup,
} from "../shared/choice.ts";
import type { ChoiceEntriesSource, DataType } from "../shared/index.ts";
import type { Finding, Scope } from "../resources/registry.ts";
import { checkOutcomeReference } from "../resources/outcome.ts";
import {
  checkExpressionScope,
  expressionMentionsIdentifier,
} from "./expression-checks.ts";
import { checkContentMarkup } from "./content-markup.ts";
import { checkChoiceGroups } from "./choice-group-labels.ts";
import { inlineTerminateOutcomes } from "./element-reads.ts";
import { parseExpression } from "../expressions/index.ts";

export type DataTypeCheckCtx = {
  scope: Scope;
  findings: Finding[];
  visited: Set<string>;
  undeclaredIdentifierLevel?: Finding["level"];
  arrayBindingScalarComparisonLevel?: Finding["level"];
};

function isNumericChoiceValue(value: Choice["value"]): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Rating scales that label only the endpoints (e.g. 1 = "Strongly disagree",
 * 5 = "Strongly agree") with intentionally blank interior display text.
 * Interior points still carry numeric `value` codes for the dataset.
 */
export function isEndpointOnlyLabelledScale(
  choices: readonly Choice[],
): boolean {
  if (choices.length < 3) return false;

  const numeric: { value: number; label: string }[] = [];
  for (const choice of choices) {
    if (!isNumericChoiceValue(choice.value)) return false;
    numeric.push({
      value: choice.value,
      label: typeof choice.label === "string" ? choice.label : "",
    });
  }

  numeric.sort((a, b) => a.value - b.value);

  for (let i = 1; i < numeric.length; i++) {
    if (numeric[i]!.value !== numeric[i - 1]!.value + 1) return false;
  }

  const first = numeric[0]!;
  const last = numeric[numeric.length - 1]!;
  if (first.label.trim().length === 0 || last.label.trim().length === 0) {
    return false;
  }

  for (let i = 1; i < numeric.length - 1; i++) {
    if (numeric[i]!.label.trim().length > 0) return false;
  }

  return true;
}

export function visitDataType(
  type: DataType,
  path: string,
  ctx: DataTypeCheckCtx,
  /**
   * The enclosing resource's own name. When provided, choice-level predicate
   * expressions that reference this identifier are flagged as self-referential.
   */
  selfRefName?: string,
): void {
  ctx.visited.add(path);
  switch (type.kind) {
    case "radio":
    case "checkbox":
    case "rank":
      visitChoiceSource(type.choices, `${path}.choices`, ctx, selfRefName);
      return;
    case "grid":
      visitChoiceSource(type.rows, `${path}.rows`, ctx, selfRefName);
      if (type.columns !== undefined)
        visitChoiceSource(type.columns, `${path}.columns`, ctx, selfRefName);
      return;
    default:
      return;
  }
}

function visitChoiceSource(
  src: ChoiceEntriesSource,
  path: string,
  ctx: DataTypeCheckCtx,
  selfRefName?: string,
): void {
  ctx.visited.add(path);
  switch (src.kind) {
    case "static": {
      // Non-sequential numeric codes are valid (for example 98/999
      // for special states), so we don't enforce anything on the value
      // sequence here.
      const endpointOnlyScale = isEndpointOnlyLabelledScale(
        flattenChoices(src.choices),
      );
      checkChoiceGroups(src.choices, `${path}.choices`, ctx.findings);
      src.choices.forEach((entry, i) => {
        const entryPath = `${path}.choices[${i}]`;
        if (isChoiceGroup<Choice, ChoiceGroup>(entry)) {
          ctx.visited.add(entryPath);
          entry.choices.forEach((choice, j) =>
            visitChoice(
              choice,
              `${entryPath}.choices[${j}]`,
              ctx,
              endpointOnlyScale,
              selfRefName,
            ),
          );
        } else
          visitChoice(entry, entryPath, ctx, endpointOnlyScale, selfRefName);
      });
      return;
    }
    case "expression": {
      checkExpressionScope(
        src.expression,
        `${path}.expression`,
        ctx.scope,
        ctx.findings,
        undefined,
        {
          undeclaredIdentifierLevel: ctx.undeclaredIdentifierLevel,
          arrayBindingScalarComparisonLevel:
            ctx.arrayBindingScalarComparisonLevel,
        },
      );
      const parsed = parseExpression(src.expression);
      if (parsed.ok)
        for (const outcome of new Set(inlineTerminateOutcomes(parsed.node)))
          checkOutcomeReference(
            outcome,
            `${path}.expression`,
            ctx.scope,
            (finding) => ctx.findings.push(finding),
            { owner: "a choice's `terminate.outcome`" },
          );
      return;
    }
  }
}

function visitChoice(
  c: Choice,
  choicePath: string,
  ctx: DataTypeCheckCtx,
  endpointOnlyScale: boolean,
  selfRefName: string | undefined,
): void {
  ctx.visited.add(choicePath);
  if (
    !endpointOnlyScale &&
    typeof c.label === "string" &&
    c.label.trim().length === 0
  ) {
    ctx.findings.push({
      path: choicePath,
      level: "low",
      reason: "choice label is empty",
    });
  }
  if (typeof c.label === "string") {
    checkContentMarkup(c.label, `${choicePath}.label`, ctx.findings);
  }
  if (c.terminate?.outcome !== undefined)
    checkOutcomeReference(
      c.terminate.outcome,
      `${choicePath}.terminate.outcome`,
      ctx.scope,
      (finding) => ctx.findings.push(finding),
      { owner: "a choice's `terminate.outcome`" },
    );
  if (c.when === undefined) return;
  checkExpressionScope(
    c.when,
    `${choicePath}.when`,
    ctx.scope,
    ctx.findings,
    undefined,
    {
      undeclaredIdentifierLevel: ctx.undeclaredIdentifierLevel,
      arrayBindingScalarComparisonLevel: ctx.arrayBindingScalarComparisonLevel,
      root: "condition",
    },
  );
  if (
    selfRefName !== undefined &&
    expressionMentionsIdentifier(c.when, selfRefName)
  ) {
    ctx.findings.push({
      path: `${choicePath}.when`,
      level: "medium",
      reason: `choice "${String(c.value)}" \`when\` references its own parent "${selfRefName}" — whether a choice is shown cannot depend on the question's own answer (the question has no data while its choices are shown). Reference an earlier element instead, or move the condition to a follow-up question's \`when\`.`,
    });
  }
}
