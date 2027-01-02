/**
 * Choices written literally inside a `choices` expression, such as the
 * "None of them" in `concat(Q7.shown, [{ value = 97, label = "None of them" }])`,
 * and likewise inside the other lists written as expressions: a grid's rows
 * and columns, a `maxdiff`'s `items`, a `conjoint`'s `attributes` and levels.
 *
 * Their labels are translatable like any other choice label: a choice is
 * addressed by its value and a group by its key, wherever in the expression
 * it is written. Only a label written as a plain string is translatable; a
 * label computed by the expression is not text an author wrote.
 */
import { parseExpression, type Node } from "./expressions/parse.ts";
import type { ChoiceValue } from "./shared/choice.ts";
import {
  quotedTemplateEnd,
  quotedTemplateSource,
} from "./shared/template-source.ts";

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
  if (quote === '"') return quotedTemplateEnd(source, start);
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

/** Offset where the value of `name` starts, directly inside the object `{ … }` at `open`. */
function fieldValue(
  source: string,
  open: number,
  close: number,
  name: string,
): number | undefined {
  const pattern = new RegExp(`^${name}\\s*[=:]\\s*`);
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
    const key = pattern.exec(source.slice(i, close));
    if (key && !/[A-Za-z0-9_]/.test(source[i - 1] ?? ""))
      return i + key[0].length;
  }
  return undefined;
}

/** The string literal that is the value of `name` directly inside the object at `open`. */
function stringField(
  source: string,
  open: number,
  close: number,
  name: string,
): { start: number; end: number } | undefined {
  const start = fieldValue(source, open, close, name);
  if (start === undefined || source[start] !== '"') return undefined;
  return { start, end: stringEnd(source, start) };
}

/** The `label` string literal directly inside the object `{ … }` at `open`. */
function labelLiteral(
  source: string,
  open: number,
  close: number,
): { start: number; end: number } | undefined {
  return stringField(source, open, close, "label");
}

/**
 * The `message` string literal of a choice's inline terminate,
 * `terminate = { message = "…" }`, inside the choice object at `open`.
 */
function terminateMessageLiteral(
  source: string,
  open: number,
  close: number,
): { start: number; end: number; text: string } | undefined {
  const at = fieldValue(source, open, close, "terminate");
  if (at === undefined || source[at] !== "{") return undefined;
  const span = stringField(source, at, closingBracket(source, at), "message");
  if (!span) return undefined;
  const parsed = parseExpression(source.slice(span.start, span.end));
  return parsed.ok &&
    parsed.node.t === "lit" &&
    typeof parsed.node.v === "string"
    ? { ...span, text: parsed.node.v }
    : undefined;
}

function literal(node: Node | undefined): ChoiceValue | undefined {
  if (node?.t !== "lit") return undefined;
  return typeof node.v === "string" ||
    typeof node.v === "number" ||
    typeof node.v === "boolean"
    ? node.v
    : undefined;
}

/** An object literal `{ … }` with a plain-string `label`, as written. */
type LabelledObject = {
  open: number;
  close: number;
  entries: Map<string, Node>;
  label: string;
  start: number;
  end: number;
};

/** Every object literal in `expression` whose `label` is a plain string. */
function labelledObjects(expression: string): LabelledObject[] {
  const out: LabelledObject[] = [];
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
    out.push({ open: i, close, entries, label: label.v, ...span });
  }
  return out;
}

/** Every literal choice and group label written in a `choices` expression. */
export function expressionChoiceLabels(
  expression: string,
): ExpressionChoiceLabel[] {
  return labelledObjects(expression).flatMap(
    ({ entries, label, start, end }) => {
      const value = literal(entries.get("value"));
      const key = literal(entries.get("key"));
      const address =
        value !== undefined
          ? { value }
          : typeof key === "string" && entries.has("choices")
            ? { key }
            : undefined;
      return address ? [{ address, label, start, end }] : [];
    },
  );
}

/**
 * The translation field key of a literal: `choices.<value or key>.label`, or
 * the same under another list, such as a grid's `rows` or a `maxdiff`'s
 * `items`.
 */
export function expressionChoiceField(
  entry: ExpressionChoiceLabel,
  list = "choices",
): string {
  return `${list}.${"value" in entry.address ? String(entry.address.value) : entry.address.key}.label`;
}

/** A literal label written in an expression, with its translation field key. */
export type ExpressionLabel = {
  field: string;
  /** The label as written. */
  label: string;
  /** Span of the label's string literal, quotes included, in the expression. */
  start: number;
  end: number;
};

/**
 * The literal labels of a list of choices written as an expression, keyed
 * under `list`: `choices`, `rows`, `items` or `attributes.<name>.levels`.
 * A literal choice's inline terminate message is offered under the choice
 * too: `choices.<value>.terminate.message`.
 */
export function expressionListLabels(
  expression: string,
  list: string,
): ExpressionLabel[] {
  const labels = expressionChoiceLabels(expression).map((entry) => ({
    field: expressionChoiceField(entry, list),
    label: entry.label,
    start: entry.start,
    end: entry.end,
  }));
  const messages = labelledObjects(expression).flatMap(
    ({ open, close, entries }): ExpressionLabel[] => {
      const value = literal(entries.get("value"));
      const message =
        value === undefined
          ? undefined
          : terminateMessageLiteral(expression, open, close);
      return message
        ? [
            {
              field: `${list}.${String(value)}.terminate.message`,
              label: message.text,
              start: message.start,
              end: message.end,
            },
          ]
        : [];
    },
  );
  return [...labels, ...messages].sort((a, b) => a.start - b.start);
}

/**
 * The literal labels of conjoint attributes written in an `attributes`
 * expression: an attribute `{ name, label, levels }` by its name, and a level
 * written inside an attribute by that attribute's name and its value.
 */
export function expressionAttributeLabels(
  expression: string,
): ExpressionLabel[] {
  const objects = labelledObjects(expression);
  const attributes = objects.flatMap((object) => {
    const name = literal(object.entries.get("name"));
    return typeof name === "string" && object.entries.has("levels")
      ? [{ object, name }]
      : [];
  });
  return objects.flatMap((object): ExpressionLabel[] => {
    const span = { label: object.label, start: object.start, end: object.end };
    const attribute = attributes.find((a) => a.object === object);
    if (attribute)
      return [{ field: `attributes.${attribute.name}.label`, ...span }];
    const value = literal(object.entries.get("value"));
    // The innermost attribute the level is written in.
    const owner = attributes
      .filter(
        (a) => a.object.open < object.open && object.close < a.object.close,
      )
      .at(-1);
    return value !== undefined && owner
      ? [
          {
            field: `attributes.${owner.name}.levels.${String(value)}.label`,
            ...span,
          },
        ]
      : [];
  });
}

/**
 * Replace the label that `labels` finds in `expression` under `field` with
 * `text`, at every place it is written: a list chosen by a condition writes
 * one choice in each branch. Another label under the same field stays.
 */
export function replaceExpressionLabel(
  expression: string,
  field: string,
  text: string,
  labels: (expression: string) => ExpressionLabel[],
): string {
  const entries = labels(expression).filter((entry) => entry.field === field);
  return entries
    .filter((entry) => entry.label === entries[0]!.label)
    .sort((a, b) => b.start - a.start)
    .reduce(
      (out, { start, end }) =>
        out.slice(0, start) + quotedTemplateSource(text) + out.slice(end),
      expression,
    );
}
