import type { Expression } from "../shared/expression.ts";
import { parseExpression, type Node } from "./parse.ts";

/**
 * Collect root identifiers referenced by an expression AST.
 *
 * This is intentionally parser/AST based rather than regex based. It walks
 * member chains, calls, computed indexes, template slots, and Terraform-style
 * for-expressions while respecting local iterator / arrow-function scope.
 */
export function referencedRootIdentifiers(expr: Expression): Set<string> {
  const parsed = parseExpression(expr);
  if (!parsed.ok) return new Set();
  return collectRootIdentifiers(parsed.node);
}

/**
 * Return the subset of known program identifiers that an expression references.
 *
 * Callers provide the known identifier set because dependency-ness is a program
 * question: `length` may be a builtin helper in one context, while a resource
 * name collision would still be handled by the caller's known-name map.
 */
export function collectExpressionDependencies(
  expr: Expression,
  knownIdentifiers: Iterable<string>,
): Set<string> {
  const known = new Set(knownIdentifiers);
  const dependencies = new Set<string>();
  const parsed = parseExpression(expr);
  if (!parsed.ok) return dependencies;
  // `year(x)` calls the function, also where an element is named "year".
  for (const name of collectRootIdentifiers(parsed.node, { calls: false })) {
    if (known.has(name)) dependencies.add(name);
  }
  return dependencies;
}

function collectRootIdentifiers(
  node: Node,
  { calls = true }: { calls?: boolean } = {},
): Set<string> {
  const out = new Set<string>();
  const localScope: Set<string>[] = [];

  function isLocal(name: string): boolean {
    for (let i = localScope.length - 1; i >= 0; i--) {
      if (localScope[i]!.has(name)) return true;
    }
    return false;
  }

  function visit(n: Node): void {
    switch (n.t) {
      case "ident":
        if (!isLocal(n.name)) out.add(n.name);
        return;
      case "member":
        visit(n.obj);
        if (n.computed) {
          const prop = parseExpression(n.prop);
          if (prop.ok) visit(prop.node);
        }
        return;
      case "call":
        if (calls || n.callee.t !== "ident") visit(n.callee);
        for (const a of n.args) visit(a);
        return;
      case "unary":
        visit(n.arg);
        return;
      case "bin":
        visit(n.left);
        visit(n.right);
        return;
      case "log":
        for (const c of n.children) visit(c);
        return;
      case "cond":
        visit(n.test);
        visit(n.cons);
        visit(n.alt);
        return;
      case "arr":
        for (const i of n.items) visit(i);
        return;
      case "obj":
        for (const [, v] of n.entries) visit(v);
        return;
      case "arrow":
        localScope.push(new Set(n.params));
        visit(n.body);
        localScope.pop();
        return;
      case "listFor":
        visit(n.source);
        localScope.push(new Set([n.valueVar, ...(n.keyVar ? [n.keyVar] : [])]));
        visit(n.body);
        if (n.filter) visit(n.filter);
        localScope.pop();
        return;
      case "objectFor":
        visit(n.source);
        localScope.push(new Set([n.valueVar, ...(n.keyVar ? [n.keyVar] : [])]));
        visit(n.keyExpr);
        visit(n.valueExpr);
        if (n.filter) visit(n.filter);
        localScope.pop();
        return;
      case "tpl":
        for (const expr of n.exprs) visit(expr);
        return;
      case "lit":
      case "unknown":
        return;
    }
  }

  visit(node);
  return out;
}
