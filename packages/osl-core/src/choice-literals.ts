/**
 * Choices written literally inside a `choices` expression, such as the
 * "None of them" in `concat(Q7.shown, [{ value = 97, label = "None of them" }])`.
 *
 * Their labels are translatable like any other choice label: a choice is
 * addressed by its value and a group by its key, wherever in the expression
 * it is written. Only a label written as a plain string is translatable; a
 * label computed by the expression is not text an author wrote.
 */
import { parseExpression, type Node } from "./expressions/parse.ts";
import type { ChoiceValue } from "./shared/choice.ts";

export type ExpressionChoiceLabel = {
  /** The choice's value, or a group's key. */
  address: { value: ChoiceValue } | { key: string };
  /** The label as written. */
  label: string;
  /** Span of the label's string literal, quotes included, in the expression. */
  start: number;
  end: number;
};

/** End offset (exclusive) of the string literal that starts at `start`. */
function stringEnd(source: string, start: number): number {
  const quote = source[start]!;
  for (let i = start + 1; i < source.length; i++) {
    if (source[i] === "\\") i++;
    else if (source[i] === quote) return i + 1;
  }
  return source.length;
}

/** Offset of the bracket that closes the one at `start`, skipping strings. */
function closingBracket(source: string, start: number): number {
  let depth = 0;
  for (let i = start; i < source.length; i++) {
    const c = source[i]!;
    if (c === '"' || c === "'") i = stringEnd(source, i) - 1;
    else if (c === "{" || c === "[" || c === "(") depth++;
    else if (c === "}" || c === "]" || c === ")") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return source.length - 1;
}

/** The `label` string literal directly inside the object `{ … }` at `open`. */
function labelLiteral(
  source: string,
  open: number,
  close: number,
): { start: number; end: number } | undefined {
  for (let i = open + 1; i < close; i++) {
    const c = source[i]!;
    if (c === '"' || c === "'") {
      i = stringEnd(source, i) - 1;
      continue;
    }
    if (c === "{" || c === "[" || c === "(") {
      i = closingBracket(source, i);
      continue;
    }
    const key = /^label\s*[=:]\s*/.exec(source.slice(i, close));
    if (key && !/[A-Za-z0-9_]/.test(source[i - 1] ?? "")) {
      const start = i + key[0].length;
      if (source[start] !== '"') return undefined;
      return { start, end: stringEnd(source, start) };
    }
  }
  return undefined;
}

function literal(node: Node | undefined): ChoiceValue | undefined {
  if (node?.t !== "lit") return undefined;
  return typeof node.v === "string" ||
    typeof node.v === "number" ||
    typeof node.v === "boolean"
    ? node.v
    : undefined;
}

/** Every literal choice and group label written in a `choices` expression. */
export function expressionChoiceLabels(
  expression: string,
): ExpressionChoiceLabel[] {
  const out: ExpressionChoiceLabel[] = [];
  for (let i = 0; i < expression.length; i++) {
    const c = expression[i]!;
    if (c === '"' || c === "'") {
      i = stringEnd(expression, i) - 1;
      continue;
    }
    if (c !== "{") continue;
    const close = closingBracket(expression, i);
    const span = labelLiteral(expression, i, close);
    if (!span) continue;
    const parsed = parseExpression(expression.slice(i, close + 1));
    if (!parsed.ok || parsed.node.t !== "obj") continue;
    const entries = new Map(parsed.node.entries);
    const label = entries.get("label");
    if (label?.t !== "lit" || typeof label.v !== "string") continue;
    const value = literal(entries.get("value"));
    const key = literal(entries.get("key"));
    const address =
      value !== undefined
        ? { value }
        : typeof key === "string" && entries.has("choices")
          ? { key }
          : undefined;
    if (address) out.push({ address, label: label.v, ...span });
  }
  return out;
}

/**
 * The translation field key of a literal: `choices.<value or key>.label`, or
 * the same under a grid's `rows` or `columns`.
 */
export function expressionChoiceField(
  entry: ExpressionChoiceLabel,
  list = "choices",
): string {
  return `${list}.${"value" in entry.address ? String(entry.address.value) : entry.address.key}.label`;
}

/** Replace the label of the literal addressed by `field` with `text`. */
export function replaceExpressionChoiceLabel(
  expression: string,
  field: string,
  text: string,
): string {
  const list = field.slice(0, field.indexOf("."));
  const entry = expressionChoiceLabels(expression).find(
    (candidate) => expressionChoiceField(candidate, list) === field,
  );
  if (!entry) return expression;
  return (
    expression.slice(0, entry.start) +
    JSON.stringify(text) +
    expression.slice(entry.end)
  );
}
