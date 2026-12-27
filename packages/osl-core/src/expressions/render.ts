/**
 * Render an expression AST back to OSL text.
 *
 * The AST keeps no parenthesis nodes, so grouping lives only in the tree's
 * shape. A child is wrapped in parentheses wherever the parser would
 * otherwise group the text differently; elsewhere the output carries no
 * parentheses.
 */
import { tokTypes, type TokenType } from "acorn";
import { quotedTemplateSource } from "../shared/template-source.ts";
import type { Node } from "./parse.ts";

// ---------------------------------------------------------------------------
// Precedence
// ---------------------------------------------------------------------------

/**
 * Binary and logical operator precedence, read from the token table the
 * parser (acorn) parses with. Higher binds tighter; every operator in the
 * table is left-associative. `**` is not in the table: the parser reads it
 * with the prefix operators (see `EXPONENT`).
 */
const BINARY_PRECEDENCE: ReadonlyMap<string, number> = (() => {
  const table = new Map<string, number>();
  for (const type of Object.values(tokTypes) as Array<
    TokenType & { binop?: number | null }
  >) {
    if (typeof type.binop !== "number") continue;
    // Labels list an operator family separated by `/` (`==/!=/===/!==`);
    // the division token's label is `/` itself.
    const ops = type.label === "/" ? ["/"] : type.label.split("/");
    for (const op of ops) table.set(op, type.binop);
  }
  return table;
})();

/** Below every binary operator: `a ? b : c`. */
const CONDITIONAL = 0;
/** Arrow functions sit at assignment level, below the conditional. */
const ARROW = -1;
/**
 * `a ** b` binds tighter than every operator in the table and is
 * right-associative. Its left operand cannot be a prefix operation
 * (`-a ** b` does not parse); its right operand can.
 */
const EXPONENT = Math.max(...BINARY_PRECEDENCE.values()) + 1;
/** Prefix operators bind tighter than every binary operator. */
const UNARY = EXPONENT + 1;
/** Member access, calls, literals and other self-delimiting forms. */
const PRIMARY = UNARY + 1;

function binaryPrecedence(op: string): number {
  return BINARY_PRECEDENCE.get(op) ?? EXPONENT;
}

function precedence(node: Node): number {
  switch (node.t) {
    case "arrow":
      return ARROW;
    case "cond":
      return CONDITIONAL;
    case "log":
    case "bin":
      return binaryPrecedence(node.op);
    case "unary":
      return UNARY;
    case "lit":
      // A negative number literal reads as a prefix minus.
      return typeof node.v === "number" && Object.is(Math.sign(node.v), -1)
        ? UNARY
        : PRIMARY;
    default:
      return PRIMARY;
  }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

/**
 * Render a node as OSL expression text that parses back to the same tree.
 */
export function renderExpression(node: Node): string {
  return renderNode(node);
}

/**
 * Like {@link renderExpression}, but `override` is asked first for every
 * node and replaces that node's rendering when it returns a string.
 */
export function renderExpressionWith(
  node: Node,
  override: (node: Node) => string | undefined,
): string {
  return renderNode(node, override);
}

function renderNode(
  node: Node,
  override?: (node: Node) => string | undefined,
): string {
  const replaced = override?.(node);
  if (replaced !== undefined) return replaced;
  const r = (child: Node) => renderNode(child, override);
  const group = (child: Node, parens: boolean) =>
    parens ? `(${r(child)})` : r(child);

  switch (node.t) {
    case "lit":
      // Text with slots is HCL: the strings in a slot are written as they are.
      return typeof node.v === "string" && /[$%]\{/.test(node.v)
        ? quotedTemplateSource(node.v)
        : JSON.stringify(node.v);
    case "ident":
      return node.name;
    case "member": {
      const obj = group(node.obj, needsGroupingAsOperand(node.obj));
      return node.computed ? `${obj}[${node.prop}]` : `${obj}.${node.prop}`;
    }
    case "call":
      return `${group(node.callee, needsGroupingAsOperand(node.callee))}(${node.args.map(r).join(", ")})`;
    case "unary": {
      const arg = group(node.arg, precedence(node.arg) < UNARY);
      // Keep `- -x` from reading as `--x`, and `typeof x` as one word.
      if (/^[A-Za-z]/.test(node.op)) return `${node.op} ${arg}`;
      if ((node.op === "-" || node.op === "+") && arg.startsWith(node.op)) {
        return `${node.op}(${r(node.arg)})`;
      }
      return `${node.op}${arg}`;
    }
    case "bin": {
      const own = binaryPrecedence(node.op);
      // Left-associative operators keep a left operand of the same
      // precedence ungrouped and group a right operand of the same
      // precedence. `**` is the reverse, and also groups a prefix
      // operation on its left.
      const left =
        own === EXPONENT
          ? precedence(node.left) < PRIMARY
          : precedence(node.left) < own;
      const right =
        own === EXPONENT
          ? precedence(node.right) < own
          : precedence(node.right) <= own;
      return `${group(node.left, left)} ${node.op} ${group(node.right, right)}`;
    }
    case "log": {
      // The parser hands `??` over as a logical node too.
      const op: string = node.op;
      const own = binaryPrecedence(op);
      return node.children
        .map((child, index) => {
          // `??` cannot share an ungrouped chain with `&&` or `||`.
          const mixesCoalesce =
            child.t === "log" &&
            child.op !== op &&
            ((child.op as string) === "??" || op === "??");
          const lower =
            index === 0 ? precedence(child) < own : precedence(child) <= own;
          return group(child, mixesCoalesce || lower);
        })
        .join(` ${op} `);
    }
    case "cond":
      // The test is parsed above the conditional; both branches accept one.
      return `${group(node.test, precedence(node.test) <= CONDITIONAL)} ? ${r(node.cons)} : ${r(node.alt)}`;
    case "arr":
      return `[${node.items.map(r).join(", ")}]`;
    case "obj":
      return `{ ${node.entries
        .map(([key, value]) => `${key}: ${r(value)}`)
        .join(", ")} }`;
    case "arrow":
      // An object body would otherwise read as a block.
      return `(${node.params.join(", ")}) => ${group(node.body, node.body.t === "obj")}`;
    case "listFor": {
      const filter = node.filter ? ` if ${r(node.filter)}` : "";
      return `[for ${iterationVariables(node)} in ${r(node.source)} : ${r(node.body)}${filter}]`;
    }
    case "objectFor": {
      const filter = node.filter ? ` if ${r(node.filter)}` : "";
      const spread = node.grouping ? "..." : "";
      // An arrow function as the key would take the `=>` separator.
      const key = group(node.keyExpr, node.keyExpr.t === "arrow");
      return `{for ${iterationVariables(node)} in ${r(node.source)} : ${key} => ${r(node.valueExpr)}${spread}${filter}}`;
    }
    case "tpl":
      // Between backticks, the form the parser reads as a template: without
      // them the text and its slots would run into the surrounding
      // expression.
      return `\`${node.quasis
        .map((quasi, index) =>
          index < node.exprs.length
            ? `${templateText(quasi)}\${${r(node.exprs[index]!)}}`
            : templateText(quasi),
        )
        .join("")}\``;
    case "unknown":
      return node.raw;
  }
}

/**
 * The static text of a template, escaped so the parser reads the same text
 * back: a backtick would end the template, `${` would open a slot and a
 * backslash would start an escape. Line breaks are written as escapes to
 * keep the expression on one line.
 */
function templateText(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    const code = char.charCodeAt(0);
    if (char === "\\" || char === "`") out += `\\${char}`;
    else if (char === "$" && text[i + 1] === "{") out += "\\$";
    else if (char === "\n") out += "\\n";
    else if (char === "\r") out += "\\r";
    else if (char === "\t") out += "\\t";
    else if (code < 0x20 || code === 0x2028 || code === 0x2029)
      out += `\\u${code.toString(16).padStart(4, "0")}`;
    else out += char;
  }
  return out;
}

function iterationVariables(node: {
  keyVar: string | null;
  valueVar: string;
}): string {
  return node.keyVar ? `${node.keyVar}, ${node.valueVar}` : node.valueVar;
}

/** The object of a member access or the callee of a call. */
function needsGroupingAsOperand(node: Node): boolean {
  // `1.x` would read as a decimal point.
  if (node.t === "lit" && typeof node.v === "number") return true;
  return precedence(node) < PRIMARY;
}
