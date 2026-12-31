/**
 * The signs of an HCL source, kept through the HCL parser.
 *
 * The HCL parser hands a quoted template over as one string. It puts the text
 * of a constant slot (`${"$"}`) and of a conditional's branch
 * (`${c ? "20%" : "10%"}`) straight into that string and drops the space a
 * `~` marker strips, so a sign there can meet a `${`, a `%{` or a `{` it did
 * not stand beside in the source: `${"$"}${price.value}` would come back as
 * `$${price.value}`, the escape for a literal `${price.value}`. `holdSigns`
 * therefore has the parser read each sign in text as a character that has no
 * meaning, one for one so that every position stays the same, and puts the
 * signs back in what the parser returns.
 *
 * It also writes a branch that is `null` as the word: `Hi${c ? " Ann" : null}`
 * would come back as `Hi%{if c} Ann%{else}null%{endif}`. Such a `null` is read
 * as a string of the same length. In text it becomes nothing, which is what a
 * slot without a value shows, and in an expression it is `null` again.
 */
import { joinTemplate } from "./template-signs.ts";

/**
 * The length of the HCL escape at `i`, or 0: `$${` and `%%{` write a literal
 * `${` and `%{`, so the text they start is not a slot or a directive.
 */
export function templateEscapeLength(src: string, i: number): number {
  const three = src.slice(i, i + 3);
  return three === "$${" || three === "%%{" ? 3 : 0;
}

type Sign = "$" | "%" | "null";
/**
 * Called for each sign in text, and for each `null` a slot can show: where it
 * is written, how long, and which.
 */
type OnSign = (at: number, length: number, sign: Sign) => void;

const HEREDOC = /<<-?[ \t]*([A-Za-z_][\w-]*)[^\n]*\n/y;
/** `null` as a whole branch of a slot's conditional, or as the whole slot. */
const NULL_BRANCH =
  /null(?=(?:\s|#[^\n]*\n|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*(?::|~?\}))/y;
/** `$` or `%` written as a code point: `\u0024`, `\U00000025`. */
const SIGN_ESCAPE = /\\(?:u00|U000000)2([45])/y;

function matchAt(
  pattern: RegExp,
  text: string,
  at: number,
): RegExpExecArray | null {
  pattern.lastIndex = at;
  return pattern.exec(text);
}

/**
 * Past HCL code from `at`: to the end of the source, or in a slot past the
 * `}` that closes it (undefined when nothing does).
 */
function readCode(
  src: string,
  at: number,
  inSlot: boolean,
  onSign: OnSign,
): number | undefined {
  let depth = 0;
  let brackets = 0;
  // The last character that is not space or a comment.
  let before = "";
  let i = at;
  while (i < src.length) {
    const c = src[i]!;
    if (c === "#" || (c === "/" && src[i + 1] === "/")) {
      const end = src.indexOf("\n", i);
      i = end === -1 ? src.length : end;
    } else if (c === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end === -1 ? src.length : end + 2;
    } else if (c === '"') {
      before = c;
      i = readText(src, i + 1, undefined, onSign);
    } else if (c === "<" && src[i + 1] === "<") {
      const heredoc = matchAt(HEREDOC, src, i);
      i = heredoc
        ? readText(src, i + heredoc[0].length, heredoc[1]!, onSign)
        : i + 2;
    } else {
      if (c === "{") depth += 1;
      else if (c === "}") {
        if (inSlot && depth === 0) return i + 1;
        depth -= 1;
      } else if (c === "(" || c === "[") brackets += 1;
      else if (c === ")" || c === "]") brackets -= 1;
      else if (
        c === "n" &&
        inSlot &&
        depth === 0 &&
        brackets === 0 &&
        /^[?:~]?$/.test(before) &&
        matchAt(NULL_BRANCH, src, i)
      )
        onSign(i, 4, "null");
      if (!/\s/.test(c)) before = c;
      i += 1;
    }
  }
  return inSlot ? undefined : i;
}

/** Past the text of a quoted string, or of the heredoc that ends at `tag`. */
function readText(
  src: string,
  at: number,
  tag: string | undefined,
  onSign: OnSign,
): number {
  const closing =
    tag === undefined
      ? undefined
      : new RegExp(`[ \\t]*${tag}[ \\t]*(?=\\r?\\n|$)`, "y");
  let i = at;
  while (i < src.length) {
    const c = src[i]!;
    if (closing && (i === at || src[i - 1] === "\n")) {
      const end = matchAt(closing, src, i);
      if (end) return i + end[0].length;
    }
    if (!closing && c === '"') return i + 1;
    if (!closing && c === "\\") {
      const sign = matchAt(SIGN_ESCAPE, src, i);
      if (sign) onSign(i, sign[0].length, sign[1] === "4" ? "$" : "%");
      i += sign ? sign[0].length : 2;
      continue;
    }
    const escape = templateEscapeLength(src, i);
    if (escape > 0) {
      i += escape;
      continue;
    }
    if (c === "$" || c === "%") {
      if (src[i + 1] === "{") {
        i = readCode(src, i + 2, true, onSign) ?? src.length;
        continue;
      }
      onSign(i, 1, c);
    }
    i += 1;
  }
  return i;
}

/**
 * Past the `}` that closes the `${` or `%{` at `at` in template text, or
 * undefined when nothing does. Reads what the slot holds as HCL: strings with
 * slots of their own, comments and heredocs.
 */
export function templateSlotEnd(text: string, at: number): number | undefined {
  return readCode(text, at + 2, true, () => {});
}

/** Past the quote that closes the string at `at`; the end when nothing does. */
export function quotedTemplateEnd(src: string, at: number): number {
  return readText(src, at + 1, undefined, () => {});
}

/**
 * Template text as a quoted HCL string. Slots, directives and the escapes `$${`
 * and `%%{`, which write a literal `${` and `%{`, are written as they are. A
 * directive is what a conditional slot compiles to: `${c ? a : ""}` is held
 * as `%{if c}${a}%{endif}`, and a literal `%{` is held as its escape.
 */
export function quotedTemplateSource(value: string): string {
  let out = "";
  let text = "";

  for (let i = 0; i < value.length; i += 1) {
    const escape = templateEscapeLength(value, i);
    if (escape > 0) {
      out += escapeQuotedTemplateText(text) + value.slice(i, i + escape);
      text = "";
      i += escape - 1;
      continue;
    }
    if ((value[i] !== "$" && value[i] !== "%") || value[i + 1] !== "{") {
      text += value[i];
      continue;
    }

    const slotEnd = templateSlotEnd(value, i);
    out += escapeQuotedTemplateText(text);
    text = "";

    if (slotEnd === undefined) {
      out += value[i] === "$" ? "$${" : "%%{";
      i += 1;
      continue;
    }

    out += value.slice(i, slotEnd);
    i = slotEnd - 1;
  }
  out += escapeQuotedTemplateText(text);

  return `"${out}"`;
}

function escapeQuotedTemplateText(value: string): string {
  return JSON.stringify(value).slice(1, -1);
}

/** Three characters `src` holds in no form, written or as a code point. */
function unusedCharacters(src: string): [string, string, string] | undefined {
  const found: string[] = [];
  for (let code = 0xe000; code <= 0xf8ff; code += 1) {
    const char = String.fromCharCode(code);
    if (src.includes(char) || new RegExp(code.toString(16), "i").test(src))
      continue;
    found.push(char);
    if (found.length === 3) return [found[0]!, found[1]!, found[2]!];
  }
  return undefined;
}

export function holdSigns(
  src: string,
): { source: string; restore(tree: unknown): unknown } | undefined {
  const held: Array<{ at: number; length: number; sign: Sign }> = [];
  readCode(src, 0, false, (at, length, sign) =>
    held.push({ at, length, sign }),
  );
  const unused = held.length > 0 ? unusedCharacters(src) : undefined;
  if (!unused) return undefined;
  const [dollar, percent, none] = unused;
  const code = (char: string) => char.charCodeAt(0).toString(16);

  let source = "";
  let from = 0;
  for (const { at, length, sign } of held) {
    if (sign === "null") {
      source += src.slice(from, at) + `"${none}${none}"`;
      from = at + length;
      continue;
    }
    const char = sign === "$" ? dollar : percent;
    source +=
      src.slice(from, at) +
      // A code point stays one of the same length: `\u0024`, `\U00000024`.
      (length === 1 ? char : src.slice(at, at + length - 4) + code(char));
    from = at + length;
  }
  source += src.slice(from);

  const heldSigns = new RegExp(`[${dollar}${percent}]+`, "g");
  const codePoint = new RegExp(
    `(\\\\(?:u|U0000))(${code(dollar)}|${code(percent)})`,
    "g",
  );
  const plain = (text: string): string =>
    text
      .replaceAll(`"${none}${none}"`, "null")
      .replaceAll(`%{else}${none}${none}%{endif}`, "%{endif}")
      .replaceAll(none, "")
      .replace(heldSigns, (run, at: number) => {
        const signs = run
          .replaceAll(dollar, () => "$")
          .replaceAll(percent, "%");
        // Signs directly before an opener or a `{` are ones the parser moved
        // there: in the source they would be part of a slot or an escape.
        const end = at + run.length;
        const next = /^[$%]?\{/.exec(text.slice(end, end + 2))?.[0] ?? "";
        const joined = joinTemplate([signs, next]);
        return joined.slice(0, joined.length - next.length);
      })
      // Code points left as written in the source of an expression.
      .replace(
        codePoint,
        (_, start: string, held: string) =>
          start + (held === code(dollar) ? "0024" : "0025"),
      );
  const restore = (value: unknown): unknown => {
    if (typeof value === "string") return plain(value);
    if (Array.isArray(value)) return value.map(restore);
    if (value === null || typeof value !== "object") return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [plain(key), restore(entry)]),
    );
  };
  return { source, restore };
}
