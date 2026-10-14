import type { Expression } from "../shared/expression.ts";
import { parseExpression, type Node } from "./parse.ts";

/** Maximum AST depth of an expression (1 for a single leaf). Unparseable → 0. */
export function expressionDepth(expr: Expression): number {
  const parsed = parseExpression(expr);
  if (!parsed.ok) return 0;
  return nodeDepth(parsed.node);
}

function nodeDepth(node: Node): number {
  switch (node.t) {
    case "lit":
    case "ident":
    case "unknown":
      return 1;
    case "member":
      return 1 + nodeDepth(node.obj);
    case "call":
      return (
        1 + Math.max(nodeDepth(node.callee), ...node.args.map(nodeDepth), 0)
      );
    case "unary":
      return 1 + nodeDepth(node.arg);
    case "bin":
      return 1 + Math.max(nodeDepth(node.left), nodeDepth(node.right));
    case "log":
      if (node.children.length === 0) return 1;
      return 1 + Math.max(...node.children.map(nodeDepth));
    case "cond":
      return (
        1 +
        Math.max(
          nodeDepth(node.test),
          nodeDepth(node.cons),
          nodeDepth(node.alt),
        )
      );
    case "arr":
      if (node.items.length === 0) return 1;
      return 1 + Math.max(...node.items.map(nodeDepth));
    case "obj":
      if (node.entries.length === 0) return 1;
      return 1 + Math.max(...node.entries.map(([, v]) => nodeDepth(v)), 0);
    case "arrow":
      return 1 + nodeDepth(node.body);
    case "listFor": {
      const parts = [nodeDepth(node.source), nodeDepth(node.body)];
      if (node.filter) parts.push(nodeDepth(node.filter));
      return 1 + Math.max(...parts);
    }
    case "objectFor": {
      const parts = [
        nodeDepth(node.source),
        nodeDepth(node.keyExpr),
        nodeDepth(node.valueExpr),
      ];
      if (node.filter) parts.push(nodeDepth(node.filter));
      return 1 + Math.max(...parts);
    }
    case "tpl":
      return (
        1 +
        Math.max(...node.exprs.map(nodeDepth), node.quasis.length > 0 ? 1 : 0)
      );
    default:
      return 1;
  }
}
