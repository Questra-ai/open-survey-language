/**
 * Carry-forward ordering helpers shared by platform adapters.
 *
 * `fromSelections.order` controls how carried choices are ordered on the
 * consuming input. `input.orderFrom` provides an explicit value sequence.
 */

import {
  parseExpression,
  type Node as QuestraExpressionNode,
} from "./expressions/index.ts";
import type { Choice, ChoiceSource, InputSpec } from "./types.ts";

export type FromSelectionsOrder = "sourceOrder" | "random" | "docOrder";

export function resolveFromSelectionsOrder(
  source: Extract<ChoiceSource, { kind: "fromSelections" }>,
): FromSelectionsOrder {
  if (source.order !== undefined) return source.order;
  if (source.align?.order !== undefined) return source.align.order;
  return "docOrder";
}

export function resolveOrderFrom(
  input: InputSpec | undefined,
): string | undefined {
  return input?.orderFrom;
}

export type ChoiceValue = Choice["value"];

function valueKey(value: ChoiceValue): string {
  return JSON.stringify(value);
}

/**
 * Parse `orderFrom` when it is a literal array of choice values.
 * Returns `undefined` when the expression is dynamic or unparsable.
 */
export function parseLiteralOrderFromValues(
  expression: string | undefined,
): ChoiceValue[] | undefined {
  if (expression === undefined) return undefined;
  const parsed = parseExpression(expression);
  if (!parsed.ok || parsed.node.t !== "arr") return undefined;
  const values: ChoiceValue[] = [];
  for (const item of parsed.node.items) {
    if (item.t !== "lit") return undefined;
    if (
      typeof item.v === "string" ||
      typeof item.v === "number" ||
      typeof item.v === "boolean"
    ) {
      values.push(item.v);
    } else {
      return undefined;
    }
  }
  return values;
}

/**
 * Reorder choices to match `orderValues`. Values not listed keep their
 * relative order after the explicitly ordered items.
 */
export function reorderChoicesByValues(
  choices: Choice[],
  orderValues: ChoiceValue[],
): Choice[] {
  const byValue = new Map(
    choices.map((choice) => [valueKey(choice.value), choice]),
  );
  const ordered: Choice[] = [];
  const seen = new Set<string>();

  for (const value of orderValues) {
    const key = valueKey(value);
    const choice = byValue.get(key);
    if (choice && !seen.has(key)) {
      ordered.push(choice);
      seen.add(key);
    }
  }

  for (const choice of choices) {
    const key = valueKey(choice.value);
    if (!seen.has(key)) ordered.push(choice);
  }

  return ordered;
}

/**
 * Apply literal `input.orderFrom` when present; otherwise return choices unchanged.
 */
export function applyLiteralOrderFrom(
  choices: Choice[],
  input: InputSpec | undefined,
): Choice[] {
  const orderValues = parseLiteralOrderFromValues(resolveOrderFrom(input));
  if (orderValues === undefined) return choices;
  return reorderChoicesByValues(choices, orderValues);
}
