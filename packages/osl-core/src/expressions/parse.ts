/**
 * Parser for OSL expressions. An HCL expression is rewritten into the form
 * Acorn reads (for example `{ a = 1 }` becomes `{ a: 1 }`) and parsed with it.
 *
 * Expression strings (`when`, `expression`, `over`, a choice's `when`, etc.)
 * are parsed into a small internal AST.
 */
import { Parser, tokTypes, type Options, type TokenType } from "acorn";
import {
  findContentTemplateSlotEnd,
  templateEscapeLength,
} from "../shared/content.ts";
import { joinTemplate } from "../shared/template-signs.ts";
import type { Expression } from "../shared/expression.ts";
import { renderExpressionWith } from "./render.ts";

// ---------------------------------------------------------------------------
// Internal AST
// ---------------------------------------------------------------------------

export type Node =
  | { t: "lit"; v: string | number | boolean | null }
  | { t: "ident"; name: string }
  | {
      t: "member";
      obj: Node;
      prop: string;
      computed: boolean;
      computedKey?: Node;
    }
  | { t: "call"; callee: Node; args: Node[] }
  | { t: "unary"; op: string; arg: Node }
  | { t: "bin"; op: string; left: Node; right: Node }
  | { t: "log"; op: "&&" | "||"; children: Node[] }
  | { t: "cond"; test: Node; cons: Node; alt: Node }
  | { t: "arr"; items: Node[] }
  | { t: "obj"; entries: Array<[string, Node]> }
  | { t: "arrow"; params: string[]; body: Node }
  /**
   * List comprehension — Terraform-style for-expression producing an
   * array: `[for x in arr : x.value if x.foo]`. `keyVar` is set for the
   * two-symbol form `[for k, v in obj : ...]` (`null` for single-symbol).
   * The iteration var(s) are lexically scoped to `body` and `filter`.
   */
  | {
      t: "listFor";
      keyVar: string | null;
      valueVar: string;
      source: Node;
      body: Node;
      filter?: Node;
    }
  /**
   * Object comprehension — Terraform-style for-expression producing an
   * object: `{for x in arr : x.key => x.value if x.foo}`. `grouping` is
   * true when the value expression is followed by `...`, switching the
   * result to a `{ [key]: value[] }` shape that buckets by key.
   */
  | {
      t: "objectFor";
      keyVar: string | null;
      valueVar: string;
      source: Node;
      keyExpr: Node;
      valueExpr: Node;
      filter?: Node;
      grouping: boolean;
    }
  /**
   * Template literal — the result of an HCL string with embedded
   * `${...}` slots used as an expression value
   * (`expression = "Hello, ${Q1.value}"`). `quasis` is the static text
   * pieces (length N+1); `exprs` is the substituted expressions
   * (length N). Interleaved at render time.
   */
  | { t: "tpl"; quasis: string[]; exprs: Node[] }
  | { t: "unknown"; raw: string };

export type ParseResult =
  { ok: true; node: Node } | { ok: false; error: string };

export function parseExpression(
  expr: Expression,
  options: {
    /** Preserve the key AST for reference compilation. */
    preserveComputedKeys?: boolean;
    /** Preserve quotes and grouping in computed keys for code generation. */
    preserveComputedSource?: boolean;
  } = {},
): ParseResult {
  let preprocessed: string;
  try {
    // Quotes inside a string's `${…}` or `%{…}` first, so every later pass
    // and Acorn read each HCL string as one JavaScript string.
    preprocessed = escapeTemplateQuotes(expr);
    // Splat next: `arr[*].foo` → `arr.__splat__.foo`. Done before the
    // for-expression pre-pass so the splat marker rides along as plain
    // member access through both transformations.
    preprocessed = preprocessSplat(preprocessed);
    // HCL object-literal syntax uses `=` between key and value
    // (`{ a = 1, b = 2 }`), but acorn parses JS where the separator is
    // `:`. Convert `=` → `:` inside `{...}` literals so the rest of the
    // pipeline (including any `[for ... : { k = v } ...]` body) sees a
    // shape acorn can parse. Run BEFORE the for-expression pre-pass so
    // the body is already in JS shape before it gets wrapped in
    // `(iter) => (body)`.
    preprocessed = preprocessObjectLiterals(preprocessed);
    preprocessed = preprocessForExpressions(preprocessed);
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  try {
    const { parsed, rest } = parseWholeExpression(preprocessed);
    // The parser stops where one expression ends. Anything but space and
    // comments after that point is not part of it, and is an error rather
    // than text to drop.
    if (rest !== undefined)
      return {
        ok: false,
        error: `unexpected text after the expression: ${JSON.stringify(rest)}`,
      };
    let node = toInternal(
      parsed as unknown as AcornNode,
      options?.preserveComputedSource ? preprocessed : undefined,
    );
    // Lift any leftover splat markers into typed `listFor` nodes.
    node = liftSplats(node);
    // Most consumers use the serialized prop; compilers need the actual key
    // AST to distinguish obj["name"] from obj[name].
    if (!options.preserveComputedKeys) node = stripComputedKeys(node);
    return { ok: true, node };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

const ACORN_OPTIONS: Options = { ecmaVersion: 2022, sourceType: "module" };

/** Longest leftover text quoted in a parse error. */
const LEFTOVER_PREVIEW = 40;

/** The parts of an Acorn parser that reading one expression uses. */
type ExpressionParser = {
  nextToken(): void;
  parseExpression(): unknown;
  /** The token after what has been parsed so far, and where it starts. */
  type: TokenType;
  start: number;
};

/**
 * Parse one expression from the start of `source`. `rest` is the text that
 * follows it, from its first token on, or undefined when only space and
 * comments follow.
 */
function parseWholeExpression(source: string): {
  parsed: unknown;
  rest: string | undefined;
} {
  const parser = new (
    Parser as unknown as new (
      options: Options,
      input: string,
      startPos: number,
    ) => ExpressionParser
  )(ACORN_OPTIONS, source, 0);
  parser.nextToken();
  const parsed = parser.parseExpression();
  if (parser.type === tokTypes.eof) return { parsed, rest: undefined };
  const text = source.slice(parser.start).trimEnd();
  return {
    parsed,
    rest:
      text.length > LEFTOVER_PREVIEW
        ? `${text.slice(0, LEFTOVER_PREVIEW)}…`
        : text,
  };
}

function stripComputedKeys(node: Node): Node {
  const mapped = mapChildren(node, stripComputedKeys);
  if (mapped.t === "member") {
    const { computedKey: _key, ...plain } = mapped;
    return plain;
  }
  return mapped;
}

// ---------------------------------------------------------------------------
// AST utilities.
// ---------------------------------------------------------------------------

/**
 * Apply `fn` to every direct child of `node`, returning a new node with
 * the rewritten children. Leaf nodes (lit, ident, unknown) pass through
 * unchanged.
 */
export function mapChildren(node: Node, fn: (n: Node) => Node): Node {
  switch (node.t) {
    case "member":
      return {
        ...node,
        obj: fn(node.obj),
        ...(node.computedKey ? { computedKey: fn(node.computedKey) } : {}),
      };
    case "call":
      return { ...node, callee: fn(node.callee), args: node.args.map(fn) };
    case "unary":
      return { ...node, arg: fn(node.arg) };
    case "bin":
      return { ...node, left: fn(node.left), right: fn(node.right) };
    case "log":
      return { ...node, children: node.children.map(fn) };
    case "cond":
      return {
        ...node,
        test: fn(node.test),
        cons: fn(node.cons),
        alt: fn(node.alt),
      };
    case "arr":
      return { ...node, items: node.items.map(fn) };
    case "obj":
      return {
        ...node,
        entries: node.entries.map(([k, v]) => [k, fn(v)] as [string, Node]),
      };
    case "arrow":
      return { ...node, body: fn(node.body) };
    case "listFor":
      return {
        ...node,
        source: fn(node.source),
        body: fn(node.body),
        filter: node.filter ? fn(node.filter) : undefined,
      };
    case "objectFor":
      return {
        ...node,
        source: fn(node.source),
        keyExpr: fn(node.keyExpr),
        valueExpr: fn(node.valueExpr),
        filter: node.filter ? fn(node.filter) : undefined,
      };
    case "tpl":
      return { ...node, exprs: node.exprs.map(fn) };
    default:
      return node;
  }
}

// ---------------------------------------------------------------------------
// AcornNode → internal Node translation
// ---------------------------------------------------------------------------

type AcornNode = {
  type: string;
  [k: string]: unknown;
};

function toInternal(n: AcornNode, sourceText?: string): Node {
  return convertInternalNode(
    n,
    (child) => toInternal(child, sourceText),
    sourceText,
  );
}

function convertInternalNode(
  n: AcornNode,
  toInternal: (child: AcornNode) => Node,
  sourceText?: string,
): Node {
  switch (n.type) {
    case "Literal":
      return {
        t: "lit",
        v: (n.value as string | number | boolean | null) ?? null,
      };
    case "Identifier":
      return { t: "ident", name: n.name as string };
    case "MemberExpression": {
      const key = n.computed ? toInternal(n.property as AcornNode) : undefined;
      return {
        t: "member",
        obj: toInternal(n.object as AcornNode),
        prop: key
          ? sourceText !== undefined
            ? sourceText.slice(
                (n.property as AcornNode).start as number,
                (n.property as AcornNode).end as number,
              )
            : key.t === "lit"
              ? String(key.v)
              : renderComputedProperty(key)
          : ((n.property as { name?: string }).name ??
            String((n.property as { value?: unknown }).value)),
        computed: Boolean(n.computed),
        ...(key ? { computedKey: key } : {}),
      };
    }
    case "CallExpression": {
      const forNode = tryConvertForPlaceholder(n, toInternal);
      if (forNode) return forNode;
      return {
        t: "call",
        callee: toInternal(n.callee as AcornNode),
        args: (n.arguments as AcornNode[]).map(toInternal),
      };
    }
    case "UnaryExpression":
      return {
        t: "unary",
        op: n.operator as string,
        arg: toInternal(n.argument as AcornNode),
      };
    case "BinaryExpression":
      return {
        t: "bin",
        op: n.operator as string,
        left: toInternal(n.left as AcornNode),
        right: toInternal(n.right as AcornNode),
      };
    case "LogicalExpression": {
      const op = n.operator as "&&" | "||";
      return {
        t: "log",
        op,
        children: [
          toInternal(n.left as AcornNode),
          toInternal(n.right as AcornNode),
        ],
      };
    }
    case "ConditionalExpression":
      return {
        t: "cond",
        test: toInternal(n.test as AcornNode),
        cons: toInternal(n.consequent as AcornNode),
        alt: toInternal(n.alternate as AcornNode),
      };
    case "ArrayExpression":
      return {
        t: "arr",
        items: (n.elements as (AcornNode | null)[])
          .filter((e): e is AcornNode => e !== null)
          .map(toInternal),
      };
    case "ObjectExpression":
      return {
        t: "obj",
        entries: (
          n.properties as Array<{ key: AcornNode; value: AcornNode }>
        ).map((p): [string, Node] => [
          (p.key as { name?: string }).name ??
            String((p.key as { value?: unknown }).value ?? ""),
          toInternal(p.value),
        ]),
      };
    case "ArrowFunctionExpression": {
      const params = (n.params as AcornNode[]).map(
        (p) => (p as { name?: string }).name ?? "",
      );
      const body = n.body as AcornNode;
      return {
        t: "arrow",
        params,
        body:
          body.type === "BlockStatement"
            ? { t: "unknown", raw: "block" }
            : toInternal(body),
      };
    }
    case "TemplateLiteral": {
      const quasis = (
        n.quasis as Array<{ value: { cooked?: string; raw?: string } }>
      ).map((q) => q.value.cooked ?? q.value.raw ?? "");
      const exprs = (n.expressions as AcornNode[]).map(toInternal);
      return { t: "tpl", quasis, exprs };
    }
    default:
      throw new Error(unsupportedSyntax(n));
  }
}

/**
 * Why a piece of JavaScript syntax the parser reads is not an expression:
 * an expression is literals, references, operators, conditionals, lists,
 * objects, `for` comprehensions and function calls, and computes one value
 * without changing anything.
 */
function unsupportedSyntax(n: AcornNode): string {
  switch (n.type) {
    case "SequenceExpression":
      return "a comma separates two expressions, and a field holds one: write a list as `[a, b]`";
    case "AssignmentExpression":
      return `\`${String(n.operator)}\` assigns a value, which an expression never does; compare with \`==\``;
    case "UpdateExpression":
      return `\`${String(n.operator)}\` changes a value, which an expression never does`;
    default:
      return `${n.type.replace(/(?<=[a-z])(?=[A-Z])/g, " ").toLowerCase()} is not part of an expression`;
  }
}

function renderComputedProperty(node: Node): string {
  return renderExpressionWith(node, (child) => {
    switch (child.t) {
      case "obj":
      case "arrow":
      case "listFor":
      case "objectFor":
      case "tpl":
      case "unknown":
        return serializeComputedFallback(child);
      default:
        return undefined;
    }
  });
}

function serializeComputedFallback(node: Node): string {
  if (node.t === "unknown") return node.raw;
  return "@unsupportedComputedProperty";
}

// ---------------------------------------------------------------------------
// For-expression pre-pass: rewrite Terraform-style `[for ...]` / `{for ...}`
// comprehensions into placeholder call expressions that acorn can parse.
// The post-pass (tryConvertForPlaceholder) lifts those back into typed
// `listFor` / `objectFor` AST nodes.
//
// Encoding scheme:
//   [for x in arr : body if cond]
//     → __listFor__({ __source__: (arr),
//                     __body__: (x) => (body),
//                     __filter__: (x) => (cond) })
//   [for k, v in obj : body]
//     → __listFor__({ __source__: (obj),
//                     __body__: (k, v) => (body) })
//   {for x in arr : k => v if cond}
//     → __objectFor__({ __source__: (arr),
//                       __key__: (x) => (k),
//                       __value__: (x) => (v),
//                       __filter__: (x) => (cond) })
//   {for x in arr : k => v...}
//     → __objectForGroup__({ __source__: (arr),
//                            __key__: (x) => (k),
//                            __value__: (x) => (v) })
// Arrow encoding lets the iter vars participate in normal lexical scoping
// during the rest of the pipeline; the post-pass extracts them out.
// ---------------------------------------------------------------------------

const LIST_FOR_PLACEHOLDER = "__listFor__";
const OBJECT_FOR_PLACEHOLDER = "__objectFor__";
const OBJECT_FOR_GROUP_PLACEHOLDER = "__objectForGroup__";

function preprocessForExpressions(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === '"' || ch === "'" || ch === "`") {
      const end = findStringEnd(src, i);
      out += src.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    if (ch === "[" || ch === "{") {
      const j = skipWs(src, i + 1);
      if (matchesWord(src, j, "for")) {
        const closeIdx = findMatchingClose(src, i);
        if (closeIdx === -1) {
          throw new Error(
            `Unterminated for-expression starting at offset ${i}`,
          );
        }
        const inner = src.slice(j + 3, closeIdx);
        out += compileForExpr(ch as "[" | "{", inner);
        i = closeIdx + 1;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return out;
}

function compileForExpr(open: "[" | "{", inner: string): string {
  // Split iter vars + source via the leading `<idents> in <source>` shape.
  const iterMatch =
    /^\s*([A-Za-z_][A-Za-z0-9_]*)(?:\s*,\s*([A-Za-z_][A-Za-z0-9_]*))?\s+in\b\s*/.exec(
      inner,
    );
  if (!iterMatch) {
    throw new Error(`Malformed for-expression header: ${inner.slice(0, 40)}`);
  }
  const iterParams = iterMatch[2]
    ? `${iterMatch[1]}, ${iterMatch[2]}`
    : iterMatch[1]!;
  const sourceStart = iterMatch[0].length;

  const colonIdx = findTopLevel(
    inner,
    sourceStart,
    (s, k) => s[k] === ":",
    /* ternary aware */ true,
  );
  if (colonIdx === -1) {
    throw new Error(
      `for-expression missing ':' separator: ${inner.slice(0, 40)}`,
    );
  }
  const sourcePart = inner.slice(sourceStart, colonIdx).trim();

  const afterColon = colonIdx + 1;
  const ifIdx = findTopLevelKeyword(inner, afterColon, "if");
  let bodyEnd: number;
  let filterPart: string | undefined;
  if (ifIdx !== -1) {
    bodyEnd = ifIdx;
    filterPart = inner.slice(ifIdx + 2).trim();
  } else {
    bodyEnd = inner.length;
    filterPart = undefined;
  }
  const bodyPart = inner.slice(afterColon, bodyEnd).trim();

  const sourceProcessed = preprocessForExpressions(sourcePart);
  const filterProcessed =
    filterPart !== undefined ? preprocessForExpressions(filterPart) : undefined;

  if (open === "[") {
    const bodyProcessed = preprocessForExpressions(bodyPart);
    const props: string[] = [
      `__source__: (${sourceProcessed})`,
      `__body__: (${iterParams}) => (${bodyProcessed})`,
    ];
    if (filterProcessed !== undefined) {
      props.push(`__filter__: (${iterParams}) => (${filterProcessed})`);
    }
    return `${LIST_FOR_PLACEHOLDER}({${props.join(", ")}})`;
  }

  // Object form: body is `key => value` optionally suffixed with `...` (grouping).
  let grouping = false;
  let keyValuePart = bodyPart;
  if (keyValuePart.endsWith("...")) {
    grouping = true;
    keyValuePart = keyValuePart.slice(0, -3).trimEnd();
  }
  const fatArrowIdx = findTopLevel(
    keyValuePart,
    0,
    (s, k) => s[k] === "=" && s[k + 1] === ">",
    false,
  );
  if (fatArrowIdx === -1) {
    throw new Error(
      `object for-expression missing 'key => value': ${keyValuePart.slice(0, 40)}`,
    );
  }
  const keyPart = keyValuePart.slice(0, fatArrowIdx).trim();
  const valuePart = keyValuePart.slice(fatArrowIdx + 2).trim();
  const keyProcessed = preprocessForExpressions(keyPart);
  const valueProcessed = preprocessForExpressions(valuePart);

  const props: string[] = [
    `__source__: (${sourceProcessed})`,
    `__key__: (${iterParams}) => (${keyProcessed})`,
    `__value__: (${iterParams}) => (${valueProcessed})`,
  ];
  if (filterProcessed !== undefined) {
    props.push(`__filter__: (${iterParams}) => (${filterProcessed})`);
  }
  const callee = grouping
    ? OBJECT_FOR_GROUP_PLACEHOLDER
    : OBJECT_FOR_PLACEHOLDER;
  return `${callee}({${props.join(", ")}})`;
}

// ---------------------------------------------------------------------------
// Quotes inside template slots
// ---------------------------------------------------------------------------
// An HCL string's `${…}` and `%{…}` hold expressions, which may quote their
// own strings: `"${lookup(t, "code", x, "label")}"`. JavaScript ends the
// string at the first inner quote, so each slot's backslashes and quotes are
// escaped, giving `"${lookup(t, \"code\", x, \"label\")}"`. The string Acorn
// reads then has exactly the text the author wrote, slots included. Strings
// in a slot's own strings are handled by the same escaping, at every depth.

function escapeTemplateQuotes(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === "`") {
      const literal = escapeTemplateLiteralQuotes(src, i);
      out += literal.text;
      i = literal.end;
      continue;
    }
    if (ch === "'") {
      const end = findStringEnd(src, i);
      out += src.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    if (ch !== '"') {
      out += ch;
      i++;
      continue;
    }
    const end = findHclStringEnd(src, i);
    if (end === undefined) return out + src.slice(i);
    out += escapeStringSlots(readSignCodePoints(src.slice(i, end + 1)));
    i = end + 1;
  }
  return out;
}

/** The template literal at `start`, the HCL strings in its slots escaped, and past it. */
function escapeTemplateLiteralQuotes(
  src: string,
  start: number,
): { text: string; end: number } {
  let text = "`";
  let i = start + 1;
  while (i < src.length) {
    if (src[i] === "`") return { text: `${text}\``, end: i + 1 };
    if (src[i] === "$" && src[i + 1] === "{") {
      const close = findContentTemplateSlotEnd(src, i);
      if (close !== undefined) {
        text += `\${${escapeTemplateQuotes(src.slice(i + 2, close))}}`;
        i = close + 1;
        continue;
      }
    }
    const length = src[i] === "\\" ? 2 : 1;
    text += src.slice(i, i + length);
    i += length;
  }
  return { text, end: src.length };
}

/** The index of the quote that closes the HCL string opening at `start`, slots skipped. */
function findHclStringEnd(src: string, start: number): number | undefined {
  let i = start + 1;
  while (i < src.length) {
    const c = src[i]!;
    if (c === "\\") {
      i += 2;
      continue;
    }
    const escape = templateEscapeLength(src, i);
    if (escape > 0) {
      i += escape;
      continue;
    }
    if ((c === "$" || c === "%") && src[i + 1] === "{") {
      const close = findSlotClose(src, i + 2);
      if (close === undefined) return undefined;
      i = close + 1;
      continue;
    }
    if (c === '"') return i;
    i++;
  }
  return undefined;
}

/** The index of the `}` that closes a slot whose body starts at `from`. */
function findSlotClose(src: string, from: number): number | undefined {
  let depth = 1;
  let i = from;
  while (i < src.length) {
    const c = src[i]!;
    if (c === '"') {
      const end = findHclStringEnd(src, i);
      if (end === undefined) return undefined;
      i = end + 1;
      continue;
    }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i;
    i++;
  }
  return undefined;
}

/** `$`, `%` or `{` written as a code point: `\u0024`, `\U0000007b`. */
const SIGN_CODE_POINT = /\\(?:u|U0000)(002[45]|007[bB])/y;

/**
 * A whole HCL string with each `$`, `%` and `{` written as a code point as
 * the character itself. JavaScript decodes them too, and `"\u0024${x}"` would
 * then read as the escape `$${x}`: here the sign gets a slot of its own.
 */
function readSignCodePoints(string: string): string {
  if (!/\\[uU]/.test(string)) return string;
  const pieces: string[] = [];
  let from = 0;
  let i = 0;
  while (i < string.length) {
    if (string[i] === "\\") {
      SIGN_CODE_POINT.lastIndex = i;
      const code = SIGN_CODE_POINT.exec(string);
      if (code) {
        pieces.push(
          string.slice(from, i),
          String.fromCharCode(parseInt(code[1]!, 16)),
        );
        from = i + code[0].length;
      }
      i += code ? code[0].length : 2;
      continue;
    }
    const escape = templateEscapeLength(string, i);
    const opens = /^[$%]\{/.test(string.slice(i, i + 2));
    if (escape === 0 && opens) {
      pieces.push(string.slice(from, i));
      from = i;
      i = findSlotClose(string, i + 2)! + 1;
    } else i += escape || 1;
  }
  return joinTemplate([...pieces, string.slice(from)]);
}

/** A whole HCL string, quotes included, with each slot's backslashes and quotes escaped. */
function escapeStringSlots(string: string): string {
  let out = "";
  let i = 0;
  while (i < string.length) {
    const c = string[i]!;
    if (c === "\\") {
      out += string.slice(i, i + 2);
      i += 2;
      continue;
    }
    const escape = templateEscapeLength(string, i);
    if (escape > 0) {
      out += string.slice(i, i + escape);
      i += escape;
      continue;
    }
    if ((c === "$" || c === "%") && string[i + 1] === "{") {
      const close = findSlotClose(string, i + 2)!;
      out += `${c}{${string.slice(i + 2, close).replace(/[\\"]/g, (m) => `\\${m}`)}}`;
      i = close + 1;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

// ---- pre-pass scanner helpers --------------------------------------------

function skipWs(src: string, i: number): number {
  while (i < src.length && /\s/.test(src[i]!)) i++;
  return i;
}

function matchesWord(src: string, i: number, word: string): boolean {
  if (src.slice(i, i + word.length) !== word) return false;
  const after = src[i + word.length];
  return after === undefined || /[^A-Za-z0-9_]/.test(after);
}

function findStringEnd(src: string, start: number): number {
  const quote = src[start]!;
  let i = start + 1;
  while (i < src.length) {
    const c = src[i]!;
    if (c === "\\") {
      i += 2;
      continue;
    }
    if (quote === "`" && c === "$" && src[i + 1] === "{") {
      i += 2;
      let depth = 1;
      while (i < src.length && depth > 0) {
        const cc = src[i]!;
        if (cc === '"' || cc === "'" || cc === "`") {
          i = findStringEnd(src, i) + 1;
          continue;
        }
        if (cc === "{") depth++;
        else if (cc === "}") depth--;
        i++;
      }
      continue;
    }
    if (c === quote) return i;
    i++;
  }
  return src.length - 1;
}

function findMatchingClose(src: string, openIdx: number): number {
  const open = src[openIdx]!;
  const stack: string[] = [open];
  let i = openIdx + 1;
  while (i < src.length) {
    const c = src[i]!;
    if (c === '"' || c === "'" || c === "`") {
      i = findStringEnd(src, i) + 1;
      continue;
    }
    if (c === "[" || c === "{" || c === "(") {
      stack.push(c);
      i++;
      continue;
    }
    if (c === "]" || c === "}" || c === ")") {
      stack.pop();
      if (stack.length === 0) return i;
      i++;
      continue;
    }
    i++;
  }
  return -1;
}

function findTopLevel(
  src: string,
  startAt: number,
  test: (s: string, k: number) => boolean,
  ternaryAware: boolean,
): number {
  let depth = 0;
  let qDepth = 0;
  let i = startAt;
  while (i < src.length) {
    const c = src[i]!;
    if (c === '"' || c === "'" || c === "`") {
      i = findStringEnd(src, i) + 1;
      continue;
    }
    if (c === "[" || c === "{" || c === "(") {
      depth++;
      i++;
      continue;
    }
    if (c === "]" || c === "}" || c === ")") {
      depth--;
      i++;
      continue;
    }
    if (depth === 0) {
      if (ternaryAware) {
        if (c === "?") {
          qDepth++;
          i++;
          continue;
        }
        if (c === ":") {
          if (qDepth > 0) {
            qDepth--;
            i++;
            continue;
          }
        }
      }
      if (test(src, i)) return i;
    }
    i++;
  }
  return -1;
}

function findTopLevelKeyword(src: string, startAt: number, kw: string): number {
  return findTopLevel(
    src,
    startAt,
    (s, k) => {
      if (s.slice(k, k + kw.length) !== kw) return false;
      const before = k > 0 ? s[k - 1]! : " ";
      const after = s[k + kw.length] ?? " ";
      return /[^A-Za-z0-9_]/.test(before) && /[^A-Za-z0-9_]/.test(after);
    },
    false,
  );
}

// ---- post-pass: placeholder-call → typed for-expression node -------------

function tryConvertForPlaceholder(
  n: AcornNode,
  toInternal: (child: AcornNode) => Node,
): Node | null {
  const callee = n.callee as AcornNode;
  if (callee.type !== "Identifier") return null;
  const name = (callee as { name?: string }).name;
  if (
    name !== LIST_FOR_PLACEHOLDER &&
    name !== OBJECT_FOR_PLACEHOLDER &&
    name !== OBJECT_FOR_GROUP_PLACEHOLDER
  ) {
    return null;
  }
  const args = n.arguments as AcornNode[];
  if (args.length !== 1) return null;
  const arg = args[0]!;
  if (arg.type !== "ObjectExpression") return null;
  const props = (
    arg.properties as Array<{ key: AcornNode; value: AcornNode }>
  ).reduce<Record<string, AcornNode>>((acc, p) => {
    const key =
      (p.key as { name?: string }).name ??
      String((p.key as { value?: unknown }).value ?? "");
    acc[key] = p.value;
    return acc;
  }, {});

  const sourceProp = props.__source__;
  if (!sourceProp) return null;
  const source = toInternal(sourceProp);

  if (name === LIST_FOR_PLACEHOLDER) {
    const bodyArrow = props.__body__;
    if (!bodyArrow || bodyArrow.type !== "ArrowFunctionExpression") return null;
    const { keyVar, valueVar } = readIterVars(bodyArrow);
    const body = arrowBody(bodyArrow, toInternal);
    const filterArrow = props.__filter__;
    const filter =
      filterArrow && filterArrow.type === "ArrowFunctionExpression"
        ? arrowBody(filterArrow, toInternal)
        : undefined;
    const result: Node = { t: "listFor", keyVar, valueVar, source, body };
    if (filter) result.filter = filter;
    return result;
  }

  // objectFor / objectForGroup
  const keyArrow = props.__key__;
  const valueArrow = props.__value__;
  if (
    !keyArrow ||
    !valueArrow ||
    keyArrow.type !== "ArrowFunctionExpression" ||
    valueArrow.type !== "ArrowFunctionExpression"
  ) {
    return null;
  }
  const { keyVar, valueVar } = readIterVars(keyArrow);
  const keyExpr = arrowBody(keyArrow, toInternal);
  const valueExpr = arrowBody(valueArrow, toInternal);
  const filterArrow = props.__filter__;
  const filter =
    filterArrow && filterArrow.type === "ArrowFunctionExpression"
      ? arrowBody(filterArrow, toInternal)
      : undefined;
  const result: Node = {
    t: "objectFor",
    keyVar,
    valueVar,
    source,
    keyExpr,
    valueExpr,
    grouping: name === OBJECT_FOR_GROUP_PLACEHOLDER,
  };
  if (filter) result.filter = filter;
  return result;
}

function readIterVars(arrow: AcornNode): {
  keyVar: string | null;
  valueVar: string;
} {
  const params = (arrow.params as AcornNode[]).map(
    (p) => (p as { name?: string }).name ?? "",
  );
  if (params.length === 1) return { keyVar: null, valueVar: params[0]! };
  if (params.length === 2) return { keyVar: params[0]!, valueVar: params[1]! };
  return { keyVar: null, valueVar: params[0] ?? "" };
}

function arrowBody(
  arrow: AcornNode,
  toInternal: (child: AcornNode) => Node,
): Node {
  const body = arrow.body as AcornNode;
  if (body.type === "BlockStatement") return { t: "unknown", raw: "block" };
  return toInternal(body);
}

// ---------------------------------------------------------------------------
// Splat expressions — Terraform-style `arr[*].foo` / `arr[*]` shortcuts.
//
// Pre-pass: every `[*]` token (whitespace tolerant) becomes the marker
// member access `.__splat__`, so acorn parses the surrounding chain as a
// plain member sequence:
//
//   arr[*].foo.bar      →   arr.__splat__.foo.bar
//   f(arr)[*].x[0].y    →   f(arr).__splat__.x[0].y
//
// Post-pass: `liftSplats` walks the typed AST and converts any member
// chain whose `.obj` spine contains `__splat__` into a `listFor`. The
// spine BELOW the marker is the source; the spine ABOVE is rebuilt as
// the body with the marker replaced by an iter ident:
//
//   arr.__splat__.foo.bar  →  [for __splat_it__ in arr : __splat_it__.foo.bar]
//
// Bare `arr[*]` (no trailing chain) lifts to `[for __splat_it__ in arr :
// __splat_it__]` — semantically the same array. The normalizer's
// alpha-conversion rule canonicalizes the iter var so splat and the
// equivalent explicit comprehension diff-equal.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// HCL object-literal pre-pass.
//
// HCL object expressions use `=` between key and value
// (`{ a = 1, b = 2 }`), but acorn parses JS where the separator is `:`.
// Walk the source string with brace-depth + string awareness; whenever we
// see an `=` at brace depth ≥ 1 that's preceded by an identifier / number /
// string / closing bracket / closing paren and is NOT part of a
// multi-character operator (`==`, `===`, `=>`, `!=`, `<=`, `>=`), rewrite
// it to `:`.
//
// Bracketed scopes (`[...]`) and parens (`(...)`) do NOT increment the
// "object-literal" depth — only `{...}` does. This is why
// `recode(arr, { 1 = 10 })` works (inside the call we open `{` which
// pushes object depth), but `arr[1 == 2]` does not get rewritten (no
// surrounding `{`, so depth stays 0).
//
// We deliberately preserve `{...}` as object-literal context unconditionally
// (we never see JS-style block bodies in expression position — every `{` in
// the expression grammar opens an object literal).
// ---------------------------------------------------------------------------

function preprocessObjectLiterals(src: string): string {
  let out = "";
  let i = 0;
  let objectDepth = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === '"' || ch === "'" || ch === "`") {
      const end = findStringEnd(src, i);
      out += src.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    if (ch === "{") {
      objectDepth++;
      out += ch;
      i++;
      continue;
    }
    if (ch === "}") {
      if (objectDepth > 0) objectDepth--;
      out += ch;
      i++;
      continue;
    }
    if (ch === "=" && objectDepth > 0) {
      // Multi-character operator detection — `==`, `===`, `=>`, and
      // (looking back) `!=`, `<=`, `>=`. None of these are HCL
      // key-value separators.
      const next = src[i + 1];
      if (next === "=" || next === ">") {
        out += ch;
        i++;
        continue;
      }
      const prevNonWs = lastNonWhitespace(out);
      if (
        prevNonWs === "=" ||
        prevNonWs === "!" ||
        prevNonWs === "<" ||
        prevNonWs === ">"
      ) {
        out += ch;
        i++;
        continue;
      }
      // Key shape — preceded by an identifier char, number, closing
      // string quote, closing paren (computed key shape), or closing
      // bracket. If anything else (an open brace, a comma, an operator)
      // sits before the `=`, this isn't a key/value separator and we
      // leave it alone.
      if (prevNonWs !== undefined && /[A-Za-z0-9_)\]"']/.test(prevNonWs)) {
        out += ":";
        i++;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return out;
}

function lastNonWhitespace(s: string): string | undefined {
  for (let k = s.length - 1; k >= 0; k--) {
    const c = s[k]!;
    if (!/\s/.test(c)) return c;
  }
  return undefined;
}

const SPLAT_MARKER = "__splat__";
const SPLAT_ITER_VAR = "__splat_it__";

function preprocessSplat(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === '"' || ch === "'" || ch === "`") {
      const end = findStringEnd(src, i);
      out += src.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    if (ch === "[") {
      let j = i + 1;
      while (j < src.length && /\s/.test(src[j]!)) j++;
      if (src[j] === "*") {
        let k = j + 1;
        while (k < src.length && /\s/.test(src[k]!)) k++;
        if (src[k] === "]") {
          out += `.${SPLAT_MARKER}`;
          i = k + 1;
          continue;
        }
      }
    }
    out += ch;
    i++;
  }
  return out;
}

function liftSplats(node: Node): Node {
  // Detect the LARGEST splat-containing member chain. We MUST handle the
  // chain at its outermost member (not at the splat node itself), so the
  // entire trailing path becomes the body of the lifted listFor. If we
  // recursed via `mapChildren` first, the bottom splat would lift in
  // isolation and the trailing chain would end up wrapping the listFor
  // — wrong.
  if (node.t === "member") {
    const found = findSplatRoot(node);
    if (found) {
      return {
        t: "listFor",
        keyVar: null,
        valueVar: SPLAT_ITER_VAR,
        source: liftSplats(found.source),
        body: liftSplats(found.body),
      };
    }
  }
  return mapChildren(node, liftSplats);
}

function findSplatRoot(
  node: Extract<Node, { t: "member" }>,
): { source: Node; body: Node } | null {
  // Walk down the .obj spine collecting member segments. When we hit the
  // marker, source = marker.obj, body = path rebuilt on top of an iter ident.
  type MemberNode = Extract<Node, { t: "member" }>;
  const path: MemberNode[] = [];
  let cur: Node = node;
  while (cur.t === "member") {
    if (cur.prop === SPLAT_MARKER && !cur.computed) {
      const source = cur.obj;
      let body: Node = { t: "ident", name: SPLAT_ITER_VAR };
      for (let i = path.length - 1; i >= 0; i--) {
        const seg = path[i]!;
        body = { ...seg, obj: body };
      }
      return { source, body };
    }
    path.push(cur);
    cur = cur.obj;
  }
  return null;
}
