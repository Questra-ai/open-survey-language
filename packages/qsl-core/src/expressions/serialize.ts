/**
 * Stringify the internal AST. Used as a normal-form key for equivalence
 * comparison and as a stable hash for OR-chain dedup.
 */
import type { Node } from "./parse.ts";

export function serialize(node: Node): string {
  switch (node.t) {
    case "lit":
      return JSON.stringify(node.v);
    case "ident":
      return node.name;
    case "member":
      return node.computed
        ? `${serialize(node.obj)}[${node.prop}]`
        : `${serialize(node.obj)}.${node.prop}`;
    case "call":
      return `${serialize(node.callee)}(${node.args.map(serialize).join(",")})`;
    case "unary":
      return `(${node.op}${serialize(node.arg)})`;
    case "bin":
      return `(${serialize(node.left)}${node.op}${serialize(node.right)})`;
    case "log":
      return `(${node.children.map(serialize).join(node.op)})`;
    case "cond":
      return `(${serialize(node.test)}?${serialize(node.cons)}:${serialize(node.alt)})`;
    case "arr":
      return `[${node.items.map(serialize).join(",")}]`;
    case "obj":
      return `{${node.entries
        .map(([k, v]) => `${k}:${serialize(v)}`)
        .sort()
        .join(",")}}`;
    case "arrow":
      return `(${node.params.join(",")})=>${serialize(node.body)}`;
    case "listFor": {
      const iters = node.keyVar
        ? `${node.keyVar},${node.valueVar}`
        : node.valueVar;
      const filterPart = node.filter ? `,if:${serialize(node.filter)}` : "";
      return `[for(${iters})in:${serialize(node.source)}=>${serialize(node.body)}${filterPart}]`;
    }
    case "objectFor": {
      const iters = node.keyVar
        ? `${node.keyVar},${node.valueVar}`
        : node.valueVar;
      const filterPart = node.filter ? `,if:${serialize(node.filter)}` : "";
      const tag = node.grouping ? "objForGroup" : "objFor";
      return `{${tag}(${iters})in:${serialize(node.source)}=>${serialize(node.keyExpr)}:${serialize(node.valueExpr)}${filterPart}}`;
    }
    case "tpl": {
      // Render in the canonical HCL shape: `text${expr}text${expr}text`.
      // Quasis are JSON-stringified to get JSON-escaped text; expressions
      // are recursed for stable comparison.
      const parts: string[] = [];
      for (let i = 0; i < node.exprs.length; i++) {
        parts.push(JSON.stringify(node.quasis[i] ?? ""));
        parts.push("${" + serialize(node.exprs[i]!) + "}");
      }
      parts.push(JSON.stringify(node.quasis[node.quasis.length - 1] ?? ""));
      return `tpl(${parts.join("+")})`;
    }
    case "unknown":
      return `@UNK[${node.raw}]`;
  }
}
