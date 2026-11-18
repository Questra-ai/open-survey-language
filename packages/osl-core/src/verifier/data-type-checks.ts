/**
 * Data-type recursion — walks an input resource's answer shape (choices /
 * matrix axes / experiment pool) and verifies its choice sources, choice
 * list references, filter expressions, and matrix shape sanity.
 *
 * Driven from each input-resource kind's `verify` rule (which constructs
 * a synthetic `DataType` from its top-level fields) and from
 * `compute`/`receive` which expose `DataType` natively.
 */
import { FILTER_IMPLICIT_PARAMS } from "../shared/input-fields.ts";
import type { Choice } from "../shared/choice.ts";
import type { ChoiceSource, DataType, MatrixAnswer } from "../shared/index.ts";
import type { Finding, Scope } from "../resources/registry.ts";
import {
  checkExpressionScope,
  expressionMentionsIdentifier,
} from "./expression-checks.ts";
import { checkContentMarkup } from "./content-markup.ts";
import { checkChoiceGroupLabels } from "./choice-group-labels.ts";
import { scopeHasName } from "./scope.ts";

export type DataTypeCheckCtx = {
  scope: Scope;
  findings: Finding[];
  visited: Set<string>;
  undeclaredIdentifierLevel?: Finding["level"];
  arrayBindingScalarComparisonLevel?: Finding["level"];
};

/** Which choice-level predicate field is valid for this DataType walk. */
export type ChoicePredicateMode = "showIf" | "when";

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
  choicePredicate: ChoicePredicateMode = "showIf",
): void {
  ctx.visited.add(path);
  switch (type.kind) {
    case "oneOf":
    case "manyOf":
    case "orderOf":
      visitChoiceSource(
        type.choices,
        `${path}.choices`,
        ctx,
        selfRefName,
        choicePredicate,
      );
      return;
    case "matrix":
      visitChoiceSource(
        type.rows,
        `${path}.rows`,
        ctx,
        selfRefName,
        choicePredicate,
      );
      visitChoiceSource(
        type.cols,
        `${path}.cols`,
        ctx,
        selfRefName,
        choicePredicate,
      );
      checkMatrixAnswer(type, `${path}.answer`, ctx.findings);
      return;
    default:
      return;
  }
}

function visitChoiceSource(
  src: ChoiceSource,
  path: string,
  ctx: DataTypeCheckCtx,
  selfRefName?: string,
  choicePredicate: ChoicePredicateMode = "showIf",
): void {
  ctx.visited.add(path);
  switch (src.kind) {
    case "static": {
      // Non-sequential numeric codes are valid (for example 98/999
      // for special states), so we don't enforce anything on the value
      // sequence here.
      const endpointOnlyScale = isEndpointOnlyLabelledScale(src.choices);
      checkChoiceGroupLabels(src.choices, `${path}.choices`, ctx.findings);
      src.choices.forEach((c, i) => {
        const choicePath = `${path}.choices[${i}]`;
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
        if (choicePredicate === "showIf") {
          if (c.when !== undefined) {
            ctx.findings.push({
              path: `${choicePath}.when`,
              level: "medium",
              reason: `choice "${String(c.value)}" declares \`when\` on a presented input — use \`showIf\` for option visibility, or model recoding as a separate \`compute\` resource.`,
            });
          }
          if (c.showIf !== undefined) {
            checkExpressionScope(
              c.showIf,
              `${choicePath}.showIf`,
              ctx.scope,
              ctx.findings,
              undefined,
              {
                undeclaredIdentifierLevel: ctx.undeclaredIdentifierLevel,
                arrayBindingScalarComparisonLevel:
                  ctx.arrayBindingScalarComparisonLevel,
              },
            );
            if (
              selfRefName !== undefined &&
              expressionMentionsIdentifier(c.showIf, selfRefName)
            ) {
              ctx.findings.push({
                path: `${choicePath}.showIf`,
                level: "medium",
                reason: `choice "${String(c.value)}" \`showIf\` references its own parent "${selfRefName}" — option visibility cannot depend on the parent ask's own answer (the parent has no data when its options are rendered). Reference an UPSTREAM resource instead, or move the gate to a follow-up question's \`when\`.`,
              });
            }
          }
        } else {
          if (c.showIf !== undefined) {
            ctx.findings.push({
              path: `${choicePath}.showIf`,
              level: "medium",
              reason: `choice "${String(c.value)}" declares \`showIf\` on a choice-backed \`compute\` — use \`when\` for bucket predicates.`,
            });
          }
          if (c.when === undefined) {
            ctx.findings.push({
              path: `${choicePath}.when`,
              level: "medium",
              reason: `choice "${String(c.value)}" is missing \`when\` — choice-backed compute buckets need a predicate.`,
            });
          } else {
            checkExpressionScope(
              c.when,
              `${choicePath}.when`,
              ctx.scope,
              ctx.findings,
              undefined,
              {
                undeclaredIdentifierLevel: ctx.undeclaredIdentifierLevel,
                arrayBindingScalarComparisonLevel:
                  ctx.arrayBindingScalarComparisonLevel,
              },
            );
            if (
              selfRefName !== undefined &&
              expressionMentionsIdentifier(c.when, selfRefName)
            ) {
              ctx.findings.push({
                path: `${choicePath}.when`,
                level: "medium",
                reason: `choice "${String(c.value)}" \`when\` references its own parent "${selfRefName}" — bucket predicates cannot depend on the compute's own answer.`,
              });
            }
          }
        }
      });
      return;
    }
    case "fromSelections": {
      if (!scopeHasName(ctx.scope, src.sourceName)) {
        ctx.findings.push({
          path,
          level: "low",
          reason: `fromSelections references undeclared "${src.sourceName}"`,
        });
      }
      if (src.filter !== undefined) {
        checkExpressionScope(
          src.filter,
          `${path}.filter`,
          ctx.scope,
          ctx.findings,
          FILTER_IMPLICIT_PARAMS,
          {
            undeclaredIdentifierLevel: ctx.undeclaredIdentifierLevel,
            arrayBindingScalarComparisonLevel:
              ctx.arrayBindingScalarComparisonLevel,
          },
        );
      }
      return;
    }
    case "fromList": {
      if (!ctx.scope.choiceLists.has(src.listName)) {
        ctx.findings.push({
          path,
          level: "low",
          reason: `fromList references undeclared list "${src.listName}"`,
        });
      }
      if (src.filter !== undefined) {
        checkExpressionScope(
          src.filter,
          `${path}.filter`,
          ctx.scope,
          ctx.findings,
          FILTER_IMPLICIT_PARAMS,
          {
            undeclaredIdentifierLevel: ctx.undeclaredIdentifierLevel,
            arrayBindingScalarComparisonLevel:
              ctx.arrayBindingScalarComparisonLevel,
          },
        );
      }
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
      return;
    }
  }
}

function checkMatrixAnswer(
  type: Extract<DataType, { kind: "matrix" }>,
  path: string,
  findings: Finding[],
): void {
  const cols = type.cols;
  const ans: MatrixAnswer | undefined = type.answer;
  if (!ans) {
    findings.push({
      path,
      level: "low",
      reason: "matrix is missing answer specification",
    });
    return;
  }
  if (
    ans.kind === "pickOne" &&
    cols.kind === "static" &&
    cols.choices.length < 2
  ) {
    findings.push({
      path,
      level: "low",
      reason: 'pickOne matrix has fewer than 2 cols — pointless to "pick one"',
    });
  }
  if (
    ans.kind === "allocate" &&
    ans.rowSum === undefined &&
    ans.colSum === undefined
  ) {
    findings.push({
      path,
      level: "low",
      reason: "allocate matrix is missing both rowSum and colSum",
    });
  }
  if (ans.kind === "rate" && cols.kind === "static") {
    const endpointOnlyScale = isEndpointOnlyLabelledScale(cols.choices);
    cols.choices.forEach((c, i) => {
      if (
        !endpointOnlyScale &&
        typeof c.label === "string" &&
        c.label.trim().length === 0
      ) {
        findings.push({
          path: `${path}.cols[${i}]`,
          level: "medium",
          reason: "rate matrix col has empty label (rating scale needs labels)",
        });
      }
    });
  }
}
