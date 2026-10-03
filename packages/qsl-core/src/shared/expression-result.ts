/** Check only literal data; never execute expressions, callbacks or resource references. */
import type { z } from "zod";
import { parseExpression, type Node } from "../expressions/parse.ts";
const unresolved = Symbol("unresolved");
function literal(node: Node): unknown {
  if (node.t === "lit") return node.v;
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
/** Undefined means not statically decidable; [] means the literal satisfies the schema. */
export function literalResultIssues(
  source: string,
  schema: z.ZodType,
): string[] | undefined {
  const parsed = parseExpression(source);
  if (!parsed.ok) return undefined;
  const value = literal(parsed.node);
  if (value === unresolved) return undefined;
  const result = schema.safeParse(value);
  return result.success
    ? []
    : result.error.issues.map(
        (issue) =>
          `${issue.path.length ? issue.path.join(".") + ": " : ""}${issue.message}`,
      );
}
