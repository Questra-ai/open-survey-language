/** Check only literal data; never execute expressions, callbacks or resource references. */
import type { z } from "zod";
import { parseExpression, type Node } from "../expressions/parse.ts";
const unresolved = Symbol("unresolved");
function literal(node: Node): unknown {
  if (node.t === "lit") return node.v;
  if (node.t === "tpl") return literalTemplate(node);
  if (node.t === "unary" && (node.op === "-" || node.op === "+")) {
    const value = literal(node.arg);
    return typeof value === "number"
      ? node.op === "-"
        ? -value
        : value
      : unresolved;
  }
  if (node.t === "arr") {
    const values = node.items.map(literal);
    return values.includes(unresolved) ? unresolved : values;
  }
  if (node.t === "obj") {
    const entries = node.entries.map(
      ([key, value]) => [key, literal(value)] as const,
    );
    return entries.some(([, value]) => value === unresolved)
      ? unresolved
      : Object.fromEntries(entries);
  }
  return unresolved;
}
/**
 * The text of a template whose slots hold only constant text, such as the
 * signs in `Type ${"%"}{if x}`; unresolved when it reads a value.
 */
function literalTemplate(node: Extract<Node, { t: "tpl" }>): unknown {
  let text = node.quasis[0] ?? "";
  for (const [index, slot] of node.exprs.entries()) {
    if (slot.t !== "lit" || typeof slot.v !== "string" || /[$%]\{/.test(slot.v))
      return unresolved;
    text += slot.v + (node.quasis[index + 1] ?? "");
  }
  return text;
}
/** Inspect literal data without evaluating expressions or calling user code. */
export function literalExpressionValue(
  source: string,
): { known: true; value: unknown } | { known: false } {
  const parsed = parseExpression(source);
  if (!parsed.ok) return { known: false };
  const value = literal(parsed.node);
  return value === unresolved ? { known: false } : { known: true, value };
}
/** Undefined means not statically decidable; [] means the literal satisfies the schema. */
export function literalResultIssues(
  source: string,
  schema: z.ZodType,
): string[] | undefined {
  const literal = literalExpressionValue(source);
  if (!literal.known) return undefined;
  const result = schema.safeParse(literal.value);
  return result.success
    ? []
    : result.error.issues.map(
        (issue) =>
          `${issue.path.length ? issue.path.join(".") + ": " : ""}${issue.message}`,
      );
}
