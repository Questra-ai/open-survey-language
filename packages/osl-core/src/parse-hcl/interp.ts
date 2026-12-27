/**
 * HCL value extraction.
 *
 * The schema has two attribute kinds with different unwrap rules:
 *
 *   - Expression-typed attrs (`when`, `expression`, `over`, `default`,
 *     `orderFrom`, `autoSet.when`, `autoSet.value`,
 *     `bindings.*`, validation `expression`) MUST be authored as bare
 *     HCL expressions. After hcl2json those arrive wrapped as
 *     `"${expr}"` strings; we strip the wrapper to recover the expression
 *     source, which acorn parses inside `expressions/parse.ts`.
 *
 *   - Content-typed attrs (`prompt`, `instructions`, `content`, choice
 *     `label`, etc.) are quoted HCL strings that may contain `${expr}`
 *     template slots. hcl2json preserves the template verbatim (`"Hello,
 *     ${Q1.value}!"`), so we just read the value as-is.
 *
 *   - Plain string-valued attrs (e.g. `section = "screener"`, `module =
 *     "@example/std/demographics"`) are read with a no-op `stripInterp`.
 */
import type { Expression } from "../shared/index.ts";
import {
  findContentTemplateSlotEnd,
  templateEscapeLength,
} from "../shared/content.ts";
import { decodeLiteralText } from "../shared/literal-text.ts";
import { HclAttributeError } from "../shared/name-reference.ts";
import {
  directiveKeyword,
  signSlot,
  splitSigns,
} from "../shared/template-signs.ts";
import { templateSlotEnd } from "../shared/template-source.ts";

/** What the one slot that is all of `raw` holds, or undefined. */
function wholeSlot(raw: string): string | undefined {
  if (!/^\$\{[\s\S]+\}$/.test(raw)) return undefined;
  // `${"$"}${price.value}` starts and ends as a slot does, and is two.
  const end = templateSlotEnd(raw, 0);
  return end === undefined || end === raw.length ? raw.slice(2, -1) : undefined;
}

/**
 * If `v` is a whole-string template (`"${expr}"`), strip the wrapper and
 * return the inner expression source. Otherwise, return the value
 * unchanged. Numbers / booleans / nulls expressed as literal templates
 * (`"${42}"`) are coerced back to their JS-typed value.
 *
 * Used for plain-string attributes where the author may have written
 * `name = "Foo"` (literal) or `name = SomeRef` (HCL ident, comes back
 * wrapped). For expression-typed attributes, prefer
 * `unwrapRuntimeExpression`, which preserves the raw expression source
 * verbatim instead of coercing primitives.
 */
export function stripInterp(v: unknown): unknown {
  if (typeof v !== "string") return v;
  const inner = wholeSlot(v);
  if (inner === undefined) return v;
  if (/^-?\d+(\.\d+)?$/.test(inner)) return Number(inner);
  if (inner === "true") return true;
  if (inner === "false") return false;
  if (inner === "null") return null;
  return inner;
}

/**
 * The source of the expression a value is, when it is one: hcl2json writes a
 * bare expression (`value = city.value`, or the same as `"${city.value}"`)
 * as one whole `${…}` slot. A number, a boolean or null in a slot is not
 * reported, as `stripInterp` reads it as that value.
 */
export function bareExpression(raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw.startsWith("${")) return undefined;
  if (findContentTemplateSlotEnd(raw, 0) !== raw.length - 1) return undefined;
  const value = stripInterp(raw);
  return typeof value === "string" ? value.trim() : undefined;
}

export function unescapeHclString(s: string): string {
  return s.replace(/\\(.)/g, (_, c) => {
    if (c === "n") return "\n";
    if (c === "t") return "\t";
    if (c === "r") return "\r";
    return c;
  });
}

/**
 * Read an expression-typed attribute. The value at this point comes from
 * hcl2json:
 *
 *   - Bare HCL expression (`when = Q1.value > 18`)        → `"${Q1.value > 18}"` → unwrap → `Q1.value > 18`.
 *   - Bare HCL function call (`expression = contains(S1.value, 1)`) → `"${contains(S1.value, 1)}"` → unwrap → `contains(S1.value, 1)`.
 *   - Quoted literal (`default = "fallback"`)             → `"fallback"` (no wrapper) → coerce to string literal source `"fallback"`.
 *   - Quoted literal number / bool                        → kept as the typed value, coerced to expression source.
 *   - Quoted template (`expression = "Hello, ${X}"`)      → `"Hello, ${X}"` (partial template) → template-literal source.
 *   - undefined                                            → undefined (caller decides whether the attr is required).
 *   - null                                                 → `"null"` expression literal.
 *   - HCL array/object literals                            → serialized back to JS-subset expression source.
 *
 * Returning a string in every non-undefined branch lets callers feed the
 * result to `parseExpression` (acorn) without further branching.
 */
export function unwrapRuntimeExpression(
  raw: unknown,
  _attr: string,
): Expression | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return "null";

  if (typeof raw === "number" || typeof raw === "boolean") {
    return String(raw);
  }

  if (Array.isArray(raw) || isPlainObject(raw)) {
    return expressionSourceFromLiteral(raw);
  }

  if (typeof raw !== "string") {
    throw new Error(
      `\`${_attr}\` must be an HCL expression, got ${JSON.stringify(raw)}`,
    );
  }

  // Whole-string wrapper: a bare HCL expression.
  return wholeSlot(raw) ?? quotedStringSource(raw);
}

/**
 * A quoted HCL string as expression source. A string with `${...}` slots is
 * a template: it is written as a JS template literal so acorn parses it as
 * one, which keeps the author's intent (a string with substituted slots)
 * without flattening it into string concatenation. A string without slots
 * is a literal, its escapes decoded. When its text holds a literal `${` or
 * `%{`, written `$${` and `%%{`, it is a template literal too: a quoted
 * string elsewhere in an expression is kept as HCL source, where `"${x}"`
 * is a slot, while a template literal is only ever read from a quoted
 * string, so the serializer can tell the text from a slot.
 */
function quotedStringSource(raw: string): Expression {
  const literal = decodeLiteralText(raw);
  if (!("text" in literal) || /[$%]\{/.test(literal.text))
    return templateLiteralSource(raw);
  // HCL has no `\b` or `\f` escape; `\u0008` and `\u000c` read the same in both.
  return JSON.stringify(literal.text).replace(
    /\\([\\bf])/g,
    (escape, char: string) =>
      char === "b" ? "\\u0008" : char === "f" ? "\\u000c" : escape,
  );
}

/**
 * A quoted HCL template, as hcl2json hands it over (backslash escapes
 * decoded, `$${` and `%%{` kept), as JS template-literal source. Its text is
 * escaped so the template literal reads the same text back, `$${` and `%%{`
 * write the literal `${` and `%{` they stand for, and each slot and directive
 * is kept as written. A literal `%{` that would read as a directive, such as
 * `%{if`, has its sign in a slot of its own, `${"%"}{if`, so that `%{if` is
 * always a condition.
 */
function templateLiteralSource(raw: string): Expression {
  let out = "`";
  for (let i = 0; i < raw.length; i += 1) {
    const escape = templateEscapeLength(raw, i);
    if (escape > 0) {
      if (raw[i] === "$") out += "\\${";
      else if (directiveKeyword(raw, i + 1)) {
        const { text, signs } = splitSigns(out, "$");
        out = `${text}${signSlot(`${signs}%`)}{`;
      } else out += "%{";
      i += escape - 1;
      continue;
    }
    if (raw[i] === "$" && raw[i + 1] === "{") {
      const end = findContentTemplateSlotEnd(raw, i);
      if (end !== undefined) {
        out += raw.slice(i, end + 1);
        i = end;
        continue;
      }
    }
    const char = raw[i]!;
    out += char === "\\" || char === "`" ? `\\${char}` : char;
  }
  return `${out}\``;
}

function expressionSourceFromLiteral(raw: unknown): Expression {
  if (raw === null) return "null";
  if (typeof raw === "number" || typeof raw === "boolean") return String(raw);

  if (typeof raw === "string") {
    return wholeSlot(raw) ?? quotedStringSource(raw);
  }

  if (Array.isArray(raw)) {
    return `[${raw.map(expressionSourceFromLiteral).join(", ")}]`;
  }

  if (isPlainObject(raw)) {
    return `{${Object.entries(raw)
      .map(
        ([key, value]) =>
          `${formatObjectKey(key)}: ${expressionSourceFromLiteral(value)}`,
      )
      .join(", ")}}`;
  }

  throw new Error(`Unsupported expression literal ${JSON.stringify(raw)}`);
}

function isPlainObject(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw);
}

function formatObjectKey(key: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
}

export function requireRuntimeExpression(
  raw: unknown,
  attr: string,
): Expression {
  const v = unwrapRuntimeExpression(raw, attr);
  if (v === undefined) {
    throw new Error(`\`${attr}\` is required`);
  }
  return v;
}

/**
 * Read a Content-typed attribute (Markdown with `${...}` template slots).
 * Returns the value verbatim — no template stripping, no escaping.
 *
 * hcl2json preserves quoted templates as-is, so a source like
 * `prompt = "Hello, ${Q1.value}!"` arrives here as the string
 * `"Hello, ${Q1.value}!"` and is passed straight through to the IR. The
 * escapes `$${` and `%%{` are kept as well: content is a template, and in
 * it they write a literal `${` and `%{`, which is neither a slot nor a
 * directive.
 */
export function readContent(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string") {
    throw new Error(
      `Content fields must be a quoted string, got ${JSON.stringify(raw)}`,
    );
  }
  return raw;
}

/**
 * Read a plain-text attribute (`metadata.name`, a `placeholder`, a `prefix`
 * or `suffix`, an `outcome`'s `label`): text shown as written, never piped
 * or evaluated. The HCL escapes are decoded to the literal text they stand
 * for; an interpolation, a directive or a bare expression is refused, since
 * nothing would ever evaluate it. A value that is not a string is returned
 * as it is, for the schema to report.
 */
export function readPlainText(raw: unknown, attribute: string): unknown {
  if (typeof raw !== "string") return raw;
  const decoded = decodeLiteralText(raw);
  if ("text" in decoded) return decoded.text;
  const two = decoded.sequence;
  throw new HclAttributeError(
    attribute,
    two === "${"
      ? `${attribute} is plain text, shown as written: it cannot pipe a value or hold an expression. Write \`$${two}\` for a literal \`${two}\``
      : `${attribute} is plain text, shown as written: it cannot hold a template directive. Write \`%${two}\` for a literal \`${two}\``,
    two,
  );
}

/**
 * Read a `pattern`: a regular expression, fixed when the survey is written.
 * The HCL escapes are decoded; an interpolation, a directive or a bare
 * expression is refused, as nothing would evaluate it and the portable
 * pattern subset has no `${` or `%{` (`$` is the end anchor, and `{` starts
 * a count). A value that is not a string is returned for the schema to
 * report.
 */
export function readPattern(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  const decoded = decodeLiteralText(raw);
  if ("text" in decoded) return decoded.text;
  throw new HclAttributeError(
    "pattern",
    "pattern is a regular expression, fixed when the survey is written: it cannot pipe a value or hold an expression or a template directive. To match `$` or `{` as a character, escape it: `\\$`, `\\{`",
    decoded.sequence,
  );
}
