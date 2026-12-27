/**
 * Expression source as HCL writes it.
 *
 * The normalized form holds a quoted template from an expression field
 * (`default = "Hello, ${city.value}"`) as a template literal between
 * backticks, the form the expression parser reads as one. HCL has no
 * backticks: its templates are quoted strings. `hclExpressionSource` writes
 * every template literal in an expression as a quoted HCL template and leaves
 * the rest of the source as it is.
 *
 * In a template literal `${…}` is a slot, `\${` a literal `${`, and `%{if …}`,
 * `%{else}` and `%{endif}` a condition, as in the string the author wrote. Any
 * other `%{` is text, and a literal `%{if` is held as `${"%"}{if`.
 */
import { templateSlotEnd } from "./template-source.ts";
import { templateEscapeLength } from "./content.ts";
import { directiveKeyword, signSlot, splitSigns } from "./template-signs.ts";

/** Index of the character that closes a quoted string or template at `start`. */
function stringEnd(src: string, start: number): number {
  const quote = src[start]!;
  for (let i = start + 1; i < src.length; i += 1) {
    const char = src[i]!;
    if (char === "\\") {
      i += 1;
      continue;
    }
    if (char === quote) return i;
    // A quoted string is HCL: an escape opens nothing, and a directive nests
    // strings as a slot does. Between backticks only `${` opens a slot.
    const escape = quote === '"' ? templateEscapeLength(src, i) : 0;
    if (escape > 0) {
      i += escape - 1;
      continue;
    }
    if (
      (char === "$" || (char === "%" && quote === '"')) &&
      src[i + 1] === "{"
    ) {
      const end = slotEnd(src, i);
      if (end !== undefined) i = end;
    }
  }
  return src.length - 1;
}

/** Index of the `}` that closes the `${` at `start`, or undefined. */
function slotEnd(src: string, start: number): number | undefined {
  let depth = 1;
  for (let i = start + 2; i < src.length; i += 1) {
    const char = src[i]!;
    if (char === '"' || char === "'" || char === "`") {
      i = stringEnd(src, i);
      continue;
    }
    if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return undefined;
}

const SIMPLE_ESCAPES: Readonly<Record<string, string>> = {
  n: "\n",
  r: "\r",
  t: "\t",
  b: "\b",
  f: "\f",
  v: "\v",
};

/**
 * The character a template-literal escape at `src[i] === "\\"` stands for,
 * and the index of its last character.
 */
function readEscape(src: string, i: number): { text: string; end: number } {
  const next = src[i + 1];
  if (next === undefined) return { text: "", end: i };
  if (next in SIMPLE_ESCAPES)
    return { text: SIMPLE_ESCAPES[next]!, end: i + 1 };
  if (next === "0" && !/[0-9]/.test(src[i + 2] ?? ""))
    return { text: "\0", end: i + 1 };
  if (next === "x" && /^[0-9A-Fa-f]{2}$/.test(src.slice(i + 2, i + 4)))
    return {
      text: String.fromCharCode(parseInt(src.slice(i + 2, i + 4), 16)),
      end: i + 3,
    };
  if (next === "u") {
    const braced = /^\{([0-9A-Fa-f]+)\}/.exec(src.slice(i + 2));
    if (braced)
      return {
        text: String.fromCodePoint(parseInt(braced[1]!, 16)),
        end: i + 1 + braced[0].length,
      };
    if (/^[0-9A-Fa-f]{4}$/.test(src.slice(i + 2, i + 6)))
      return {
        text: String.fromCharCode(parseInt(src.slice(i + 2, i + 6), 16)),
        end: i + 5,
      };
  }
  // A line continuation writes nothing.
  if (next === "\n") return { text: "", end: i + 1 };
  if (next === "\r")
    return { text: "", end: src[i + 2] === "\n" ? i + 2 : i + 1 };
  return { text: next, end: i + 1 };
}

/**
 * Template text as the text of a quoted HCL template: quotes, backslashes
 * and control characters escaped, and `${` and `%{` written `$${` and
 * `%%{` so that they stay text.
 */
function hclTemplateText(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    const code = char.charCodeAt(0);
    if ((char === "$" || char === "%") && text[i + 1] === "{")
      out += char + char;
    else if (char === '"' || char === "\\") out += `\\${char}`;
    else if (char === "\n") out += "\\n";
    else if (char === "\r") out += "\\r";
    else if (char === "\t") out += "\\t";
    else if (code < 0x20 || code === 0x2028 || code === 0x2029)
      out += `\\u${code.toString(16).padStart(4, "0")}`;
    else out += char;
  }
  return out;
}

/** A template literal's decoded text, and each slot's source by its place. */
type TemplateLiteral = {
  /** Text and slots in one, the slots as written: `Cost ${price.value}`. */
  text: string;
  /** Where in `text` each slot starts, and just past its `}`. */
  slots: Map<number, number>;
  /** Index of the closing backtick in the source. */
  end: number;
};

function readTemplateLiteral(src: string, start: number): TemplateLiteral {
  let text = "";
  const slots = new Map<number, number>();
  for (let i = start + 1; i < src.length; i += 1) {
    const char = src[i]!;
    if (char === "\\") {
      const escape = readEscape(src, i);
      text += escape.text;
      i = escape.end;
      continue;
    }
    if (char === "`") return { text, slots, end: i };
    const end =
      char === "$" && src[i + 1] === "{" ? slotEnd(src, i) : undefined;
    if (end !== undefined) {
      const at = text.length;
      text += src.slice(i, end + 1);
      slots.set(at, text.length);
      i = end;
      continue;
    }
    text += char;
  }
  return { text, slots, end: src.length - 1 };
}

/**
 * Where in a template literal's text each directive starts, and just past its
 * `}`. None when they do not pair up: HCL would refuse such a template, so
 * the text is only text.
 */
function directivesIn({ text, slots }: TemplateLiteral): Map<number, number> {
  const found = new Map<number, number>();
  const open: string[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const slot = slots.get(i);
    if (slot !== undefined) {
      i = slot - 1;
      continue;
    }
    const keyword = directiveKeyword(text, i);
    const end = keyword && templateSlotEnd(text, i);
    if (!end) continue;
    const inside = open.at(-1);
    if (keyword === "if" || keyword === "for") open.push(keyword);
    else if (keyword === "else" && inside === "if")
      open[open.length - 1] = "else";
    else if (
      (keyword === "endif" && (inside === "if" || inside === "else")) ||
      (keyword === "endfor" && inside === "for")
    )
      open.pop();
    else return new Map();
    found.set(i, end);
    i = end - 1;
  }
  return open.length === 0 ? found : new Map();
}

/** The template literal at `start` as a quoted HCL template, and its end. */
function hclTemplate(
  src: string,
  start: number,
): { text: string; end: number } {
  const literal = readTemplateLiteral(src, start);
  const directives = directivesIn(literal);
  let out = "";
  let text = "";
  /** The text so far, a sign that would run into `opener` in its own slot. */
  const flush = (opener?: "$" | "%"): void => {
    const split = opener ? splitSigns(text, opener) : { text, signs: "" };
    out += hclTemplateText(split.text);
    if (split.signs) out += signSlot(split.signs);
    text = "";
  };
  for (let i = 0; i < literal.text.length; i += 1) {
    const slot = literal.slots.get(i);
    const end = slot ?? directives.get(i);
    if (end === undefined) {
      text += literal.text[i];
      continue;
    }
    flush(slot === undefined ? "%" : "$");
    out +=
      slot === undefined
        ? literal.text.slice(i, end)
        : `\${${hclExpressionSource(literal.text.slice(i + 2, end - 1))}}`;
    i = end - 1;
  }
  flush();
  return { text: `"${out}"`, end: literal.end };
}

/**
 * Expression source with each template literal written as a quoted HCL
 * template. Everything else is kept as written.
 */
export function hclExpressionSource(source: string): string {
  if (!source.includes("`")) return source;
  let out = "";
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i]!;
    if (char === '"' || char === "'") {
      const end = stringEnd(source, i);
      out += source.slice(i, end + 1);
      i = end;
      continue;
    }
    if (char === "`") {
      const template = hclTemplate(source, i);
      out += template.text;
      i = template.end;
      continue;
    }
    out += char;
  }
  return out;
}
