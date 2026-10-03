import type { ChoiceValue } from "./schema";
import type { Span } from "./source";
import type { AnswerBinding } from "./authoring-types";
type Issue = (span: Span, code: string, message: string) => void;
interface Token extends Span {
  text: string;
  kind: "id" | "literal" | "symbol";
  value?: ChoiceValue | null;
}
export type ExpressionNode =
  | (Span & { kind: "literal"; value: ChoiceValue | null })
  | (Span & { kind: "ref"; name: string; member: string })
  | (Span & { kind: "not"; arg: Node })
  | (Span & { kind: "binary"; op: string; left: Node; right: Node })
  | (Span & { kind: "contains"; array: Node; item: Node });
type Node = ExpressionNode;
class Invalid extends Error {
  constructor(
    readonly span: Span,
    message: string,
  ) {
    super(message);
  }
}
/** A small inert syntax reader. It never invokes JS, eval, Function or a product evaluator. */
function lex(source: string, offset = 0): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const rest = source.slice(i);
    const skip = /^(?:\s+|#[^\n]*|\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.exec(rest);
    if (skip) {
      i += skip[0].length;
      continue;
    }
    const text =
      /^(?:"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[A-Za-z_][A-Za-z0-9_]*|==|!=|&&|\|\||[.(),!{}\[\]=:])/.exec(
        rest,
      )?.[0];
    if (!text)
      throw new Invalid(
        { start: offset + i, end: offset + i + 1 },
        "Unsupported expression syntax. Use the documented boolean reference profile.",
      );
    const span = { start: offset + i, end: offset + i + text.length };
    i += text.length;
    if (
      text.startsWith('"') ||
      /^-?\d/.test(text) ||
      ["true", "false", "null"].includes(text)
    ) {
      let value: ChoiceValue | null;
      try {
        value = JSON.parse(text);
      } catch {
        throw new Invalid(
          span,
          "Use a literal string, number, boolean or null.",
        );
      }
      if (
        (typeof value === "string" && /\$\{|%\{/.test(value)) ||
        (typeof value === "number" && !Number.isFinite(value))
      )
        throw new Invalid(
          span,
          "Use finite literal values without interpolation.",
        );
      tokens.push({ ...span, text, kind: "literal", value });
    } else
      tokens.push({
        ...span,
        text,
        kind: /^[A-Za-z_]/.test(text) ? "id" : "symbol",
      });
  }
  return tokens;
}

/** Tolerant literal reading for completion/hover only; HCL parsing remains authoritative. */
export function readAuthoringLiteral(source: string): unknown {
  try {
    const tokens = lex(source);
    let i = 0;
    const take = (text: string) => {
      if (tokens[i]?.text === text) {
        i++;
        return true;
      }
      return false;
    };
    function read(): unknown {
      const t = tokens[i++];
      if (!t) throw new Error("incomplete");
      if (t.kind === "literal") return t.value;
      if (t.text === "[") {
        const values: unknown[] = [];
        while (!take("]")) {
          values.push(read());
          take(",");
        }
        return values;
      }
      if (t.text === "{") {
        const value: Record<string, unknown> = Object.create(null);
        while (!take("}")) {
          const key = tokens[i++];
          if (
            !key ||
            (key.kind !== "id" && typeof key.value !== "string") ||
            !(take("=") || take(":"))
          )
            throw new Error("invalid");
          value[String(key.value ?? key.text)] = read();
          take(",");
        }
        return value;
      }
      throw new Error("nonliteral");
    }
    const value = read();
    return i === tokens.length ? value : undefined;
  } catch {
    return undefined;
  }
}

export function parseExpression(source: string, offset = 0): Node {
  if (source.length > 4096)
    throw new Invalid(
      { start: offset, end: offset + source.length },
      "Keep authoring expressions within 4096 characters.",
    );
  const tokens = lex(source, offset);
  let i = 0;
  if (tokens.length > 256)
    throw new Invalid(
      tokens[256]!,
      "Keep authoring expressions within 256 tokens.",
    );
  const here = () =>
    tokens[i] ?? { start: offset + source.length, end: offset + source.length };
  const take = (text: string) => {
    if (tokens[i]?.text === text) return tokens[i++];
  };
  const expect = (text: string) => {
    const t = take(text);
    if (!t)
      throw new Invalid(here(), `Expected ${text} in the bounded expression.`);
    return t;
  };
  function atom(): Node {
    const t = tokens[i++];
    if (!t)
      throw new Invalid(
        here(),
        "Expected a prior-answer reference or literal.",
      );
    if (t.text === "!") {
      const arg = atom();
      return { kind: "not", arg, start: t.start, end: arg.end };
    }
    if (t.text === "(") {
      const n = expr(0);
      expect(")");
      return n;
    }
    if (t.kind === "literal") return { ...t, kind: "literal", value: t.value! };
    if (t.text === "contains" && take("(")) {
      const array = expr(0);
      expect(",");
      const item = expr(0);
      const close = expect(")");
      return { kind: "contains", array, item, start: t.start, end: close.end };
    }
    if (t.kind === "id") {
      expect(".");
      const member = tokens[i++];
      if (member?.kind !== "id")
        throw new Invalid(member ?? here(), "Expected .value or .answered.");
      return {
        kind: "ref",
        name: t.text,
        member: member.text,
        start: t.start,
        end: member.end,
      };
    }
    throw new Invalid(
      t,
      "Unsupported expression. Use references, typed equality, boolean operators or contains(array, literal).",
    );
  }
  const precedence: Record<string, number> = {
    "||": 1,
    "&&": 2,
    "==": 3,
    "!=": 3,
  };
  function expr(min: number): Node {
    let left = atom();
    while (i < tokens.length && (precedence[tokens[i]!.text] ?? -1) >= min) {
      const op = tokens[i++]!.text;
      const right = expr(precedence[op]! + 1);
      left = {
        kind: "binary",
        op,
        left,
        right,
        start: left.start,
        end: right.end,
      };
    }
    return left;
  }
  const result = expr(0);
  if (i !== tokens.length)
    throw new Invalid(
      tokens[i]!,
      "Unsupported expression syntax; arbitrary calls, indexing, arithmetic and templates are not included.",
    );
  return result;
}
interface ValueType {
  shape: "scalar" | "array" | "error";
  values: (ChoiceValue | null)[];
  nullable?: boolean;
}
const booleanType: ValueType = { shape: "scalar", values: [false, true] };
const errorType: ValueType = { shape: "error", values: [] };
const isBoolean = (t: ValueType) =>
  t.shape === "error" ||
  (t.shape === "scalar" &&
    t.values.length > 0 &&
    t.values.every((v) => typeof v === "boolean"));

export function checkAuthoringExpression(
  source: string,
  offset: number,
  before: number,
  bindings: AnswerBinding[],
  declarations: Map<string, Span>,
  issue: Issue,
): void {
  let ast: Node;
  try {
    ast = parseExpression(source, offset);
  } catch (e) {
    if (e instanceof Invalid) {
      issue(e.span, "unsupported-expression", e.message);
      return;
    }
    throw e;
  }
  function fail(node: Node, code: string, message: string): ValueType {
    issue(node, code, message);
    return errorType;
  }
  function truthyGuards(n: Node): string[] {
    if (n.kind === "ref" && n.member === "answered") return [n.name];
    if (n.kind === "binary" && n.op === "&&")
      return [...truthyGuards(n.left), ...truthyGuards(n.right)];
    if (
      n.kind === "binary" &&
      n.op === "!=" &&
      n.left.kind === "ref" &&
      n.left.member === "value" &&
      n.right.kind === "literal" &&
      n.right.value === null
    )
      return [n.left.name];
    return [];
  }
  function infer(n: Node, guards = new Set<string>()): ValueType {
    if (n.kind === "literal") return { shape: "scalar", values: [n.value] };
    if (n.kind === "ref") {
      const declaration = declarations.get(n.name);
      if (!declaration)
        return fail(n, "unknown-reference", `Unknown resource ${n.name}.`);
      if (declaration.start >= before)
        return fail(
          n,
          "forward-reference",
          `${n.name} must be declared before this expression; self references are not allowed.`,
        );
      const b = bindings.find((x) => x.name === n.name);
      if (!b)
        return fail(
          n,
          "reference-kind",
          `${n.name} must be an earlier oneOf or manyOf in this authoring profile.`,
        );
      if (n.member === "answered") return booleanType;
      if (n.member !== "value")
        return fail(
          n,
          "unknown-member",
          `Use ${n.name}.value or ${n.name}.answered; .${n.member} is outside this profile.`,
        );
      const nullable = b.nullable && !guards.has(n.name);
      return {
        shape: b.shape,
        values: [
          ...b.values,
          ...(nullable && b.shape === "scalar" ? [null] : []),
        ],
        nullable,
      };
    }
    if (n.kind === "not") {
      if (!isBoolean(infer(n.arg, guards)))
        return fail(
          n.arg,
          "expression-type",
          "! requires a boolean expression.",
        );
      return booleanType;
    }
    if (n.kind === "contains") {
      const a = infer(n.array, guards),
        item = infer(n.item, guards);
      if (a.shape === "error" || item.shape === "error") return errorType;
      if (
        n.array.kind !== "ref" ||
        n.array.member !== "value" ||
        a.shape !== "array"
      )
        return fail(
          n.array,
          "expression-type",
          "contains requires an earlier manyOf.value array.",
        );
      if (a.nullable)
        return fail(
          n.array,
          "nullable-reference",
          `Guard ${n.array.name}.answered && contains(...) before using an optional or conditionally presented answer.`,
        );
      if (n.item.kind !== "literal" || n.item.value === null)
        return fail(
          n.item,
          "unsupported-expression",
          "This profile requires a non-null literal as the second contains argument.",
        );
      const itemValue = n.item.value;
      if (!a.values.some((v) => v === itemValue))
        return fail(
          n.item,
          "choice-domain",
          "This typed value is not offered by the referenced multiselect.",
        );
      return booleanType;
    }
    const left = infer(n.left, guards);
    const right = infer(
      n.right,
      n.op === "&&" ? new Set([...guards, ...truthyGuards(n.left)]) : guards,
    );
    if (left.shape === "error" || right.shape === "error") return errorType;
    if (n.op === "&&" || n.op === "||") {
      if (!isBoolean(left) || !isBoolean(right))
        return fail(
          n,
          "expression-type",
          `${n.op} requires boolean operands, not choice arrays or nonboolean codes.`,
        );
      return booleanType;
    }
    // Null comparisons are safe for either answer shape; arrays otherwise require contains.
    if (
      (n.left.kind === "literal" && n.left.value === null) ||
      (n.right.kind === "literal" && n.right.value === null)
    )
      return booleanType;
    if (left.shape !== "scalar" || right.shape !== "scalar")
      return fail(
        n,
        "expression-type",
        "Compare scalar values with ==/!=; use contains for a manyOf.value array.",
      );
    if (!left.values.some((a) => right.values.some((b) => a === b))) {
      const overlap = left.values.some((a) =>
        right.values.some((b) => typeof a === typeof b),
      );
      return fail(
        n,
        overlap ? "choice-domain" : "expression-type",
        overlap
          ? "The compared value is outside the referenced choice domain."
          : "Compared values have incompatible types; no string/number/boolean coercion is allowed.",
      );
    }
    return booleanType;
  }
  if (!isBoolean(infer(ast)))
    issue(
      ast,
      "expression-type",
      "when must produce a boolean, not an answer code or array.",
    );
}

export function expressionReferences(node: ExpressionNode): string[] {
  if (node.kind === "ref") return [node.name];
  if (node.kind === "not") return expressionReferences(node.arg);
  if (node.kind === "binary")
    return [
      ...expressionReferences(node.left),
      ...expressionReferences(node.right),
    ];
  if (node.kind === "contains")
    return [
      ...expressionReferences(node.array),
      ...expressionReferences(node.item),
    ];
  return [];
}

/** Interpreter for the checked inert AST. No coercion, dynamic lookup, JS or external calls. */
export function evaluateExpression(
  node: ExpressionNode,
  answer: (name: string) => unknown,
): unknown {
  const run = (n: ExpressionNode): unknown => evaluateExpression(n, answer);
  const bool = (value: unknown): boolean => {
    if (typeof value !== "boolean")
      throw new Error("Invalid compiled boolean expression.");
    return value;
  };
  switch (node.kind) {
    case "literal":
      return node.value;
    case "ref": {
      const value = answer(node.name) ?? null;
      return node.member === "answered" ? value !== null : value;
    }
    case "not":
      return !bool(run(node.arg));
    case "contains": {
      const array = run(node.array);
      if (!Array.isArray(array))
        throw new Error("Invalid compiled array reference.");
      return array.includes(run(node.item));
    }
    case "binary":
      if (node.op === "&&")
        return bool(run(node.left)) && bool(run(node.right));
      if (node.op === "||")
        return bool(run(node.left)) || bool(run(node.right));
      if (node.op === "==") return run(node.left) === run(node.right);
      if (node.op === "!=") return run(node.left) !== run(node.right);
      throw new Error("Invalid compiled operator.");
  }
}
