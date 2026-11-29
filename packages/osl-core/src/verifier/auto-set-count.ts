import {
  mapChildren,
  parseExpression,
  type Node,
} from "../expressions/parse.ts";
import { renderExpression } from "../expressions/render.ts";

/** A count of stored answers, including a comprehension filtered by other stored answers.
 * Time, random draws, quota totals and arbitrary calls can change between evaluations. */
function stable(node: Node, locals: readonly string[]): boolean {
  switch (node.t) {
    case "lit":
      return true;
    case "ident":
      return locals.includes(node.name);
    case "member":
      return (
        !node.computed &&
        ((node.prop === "value" && node.obj.t === "ident") ||
          stable(node.obj, locals))
      );
    case "listFor": {
      const scope = [
        ...locals,
        node.valueVar,
        ...(node.keyVar ? [node.keyVar] : []),
      ];
      return (
        stable(node.source, locals) &&
        stable(node.body, scope) &&
        (!node.filter || stable(node.filter, scope))
      );
    }
    case "bin":
      return stable(node.left, locals) && stable(node.right, locals);
    case "log":
      return node.children.every((child) => stable(child, locals));
    case "unary":
      return stable(node.arg, locals);
    case "call":
      return (
        node.callee.t === "ident" &&
        ["length", "contains"].includes(node.callee.name) &&
        node.args.every((child) => stable(child, locals))
      );
    default:
      return false;
  }
}

/** Compare comprehensions by their bound variables' positions, preserving free survey names. */
function normalizeLocals(node: Node, locals: readonly string[] = []): Node {
  const binding = (index: number) => "#local" + index;
  if (node.t === "ident") {
    const index = locals.lastIndexOf(node.name);
    return index === -1 ? node : { ...node, name: binding(index) };
  }
  if (node.t === "listFor") {
    const scope = [
      ...locals,
      node.valueVar,
      ...(node.keyVar ? [node.keyVar] : []),
    ];
    return {
      ...node,
      source: normalizeLocals(node.source, locals),
      valueVar: binding(locals.length),
      keyVar: node.keyVar ? binding(locals.length + 1) : null,
      body: normalizeLocals(node.body, scope),
      filter: node.filter ? normalizeLocals(node.filter, scope) : undefined,
    };
  }
  return mapChildren(node, (child) => normalizeLocals(child, locals));
}

type Count = { list: string; min: number; max: number; clause: string };
const reversed: Record<string, string> = {
  "==": "==",
  "<": ">",
  ">": "<",
  "<=": ">=",
  ">=": "<=",
};

/** Only conjuncts must all hold. Keep each comparison's inclusive integer interval. */
function requiredCounts(node: Node): Count[] {
  if (node.t === "log" && node.op === "&&")
    return node.children.flatMap(requiredCounts);
  if (node.t !== "bin" || !Object.hasOwn(reversed, node.op)) return [];
  const swapped = node.left.t === "lit";
  const count = swapped ? node.right : node.left;
  const bound = swapped ? node.left : node.right;
  if (
    count.t !== "call" ||
    count.callee.t !== "ident" ||
    count.callee.name !== "length" ||
    count.args.length !== 1 ||
    bound.t !== "lit" ||
    typeof bound.v !== "number" ||
    !Number.isSafeInteger(bound.v) ||
    !stable(count.args[0]!, [])
  )
    return [];
  const op = swapped ? reversed[node.op] : node.op;
  const min =
    op === "==" || op === ">=" ? bound.v : op === ">" ? bound.v + 1 : 0;
  const max =
    op === "==" || op === "<=" ? bound.v : op === "<" ? bound.v - 1 : Infinity;
  return [
    {
      list: JSON.stringify(normalizeLocals(count.args[0]!)),
      min,
      max,
      clause: renderExpression(node),
    },
  ];
}

export function autoSetCountConflict(
  when: string,
  autoWhen: string,
): string | undefined {
  const gate = parseExpression(when),
    automatic = parseExpression(autoWhen);
  if (!gate.ok || !automatic.ok) return;
  const required = requiredCounts(gate.node);
  for (const answer of requiredCounts(automatic.node)) {
    const excluded = required.find(
      (rule) =>
        rule.list === answer.list &&
        (rule.min > answer.max || answer.min > rule.max),
    );
    if (excluded)
      return `autoSet.when cannot run: the question requires \`${excluded.clause}\` before it tests \`${answer.clause}\`. The question's when must admit the automatic-answer path as well as the path that asks the respondent.`;
  }
}
