/**
 * Content is Markdown (CommonMark) with `${expression}` piping slots. The
 * host substitutes slot values at render time and converts the Markdown to
 * whatever it shows the respondent. Example:
 *   "What do you think about **${Q1.selected.label}**?"
 *
 * Conventions:
 *   - Plain single-line text needs no markup: "What is your age?"
 *   - Emphasis is Markdown: `**strong**`, `*emphasis*`.
 *   - Paragraphs are separated by a blank line.
 *   - `![alternative text](${file("logo.png").url})` embeds a stored file at that
 *     place, whatever its type (image, video, audio).
 *   - Raw HTML is not allowed, except `<u>…</u>`, `<br>` and
 *     `<span style="…">…</span>` whose style declares only `color` and
 *     `background-color`. See `./content-markup.ts`; the verifier reports
 *     anything else.
 *   - Pipe slots (`${…}`) are NOT escaped — they hold expression source,
 *     not user input. Substitution and escaping happen at render time.
 *
 * The schema accepts any string; the markup rule is a verifier rule.
 */
import { z } from "zod";
import { dynamicField } from "./dynamic-fields.ts";

export const ContentSchema = dynamicField(z.string(), {
  kind: "content",
  scope: "resource",
});
export type Content = z.infer<typeof ContentSchema>;

/**
 * The length of the HCL escape at `i`, or 0: `$${` and `%%{` write a literal
 * `${` and `%{`, so the text they start is not a slot or a directive.
 */
export function templateEscapeLength(src: string, i: number): number {
  const three = src.slice(i, i + 3);
  return three === "$${" || three === "%%{" ? 3 : 0;
}

/**
 * Collect the inner source of every top-level `${...}` slot in content.
 * Brace-aware for nested `{}` and string literals inside slots. An escaped
 * `$${` is literal text, not a slot.
 */
export function extractContentTemplateSlots(src: string): string[] {
  const out: string[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const escape = templateEscapeLength(src, i);
    if (escape > 0) {
      i += escape;
      continue;
    }
    if (src[i] === "$" && src[i + 1] === "{") {
      const end = findContentTemplateSlotEnd(src, i);
      if (end === undefined) break;
      out.push(src.slice(i + 2, end));
      i = end + 1;
      continue;
    }
    i += 1;
  }
  return out;
}

/**
 * The condition of every `%{if …}` directive in content. A conditional slot
 * compiles to one: `${c ? a : ""}` is held as `%{if c}${a}%{endif}`, so the
 * condition is the test of a conditional the author wrote.
 */
export function extractContentDirectiveConditions(src: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < src.length) {
    const escape = templateEscapeLength(src, i);
    if (escape > 0) {
      i += escape;
      continue;
    }
    if (src[i] === "%" && src[i + 1] === "{") {
      const end = findContentTemplateSlotEnd("$" + src.slice(i + 1), 0);
      if (end === undefined) break;
      const body = src
        .slice(i + 2, i + end)
        .replace(/^~/, "")
        .replace(/~$/, "")
        .trim();
      const condition = /^if\s+([\s\S]+)$/.exec(body)?.[1];
      if (condition) out.push(condition);
      i += end + 1;
      continue;
    }
    i += 1;
  }
  return out;
}

/** Index of the closing `}` for a slot that starts at `${`, or undefined. */
export function findContentTemplateSlotEnd(
  src: string,
  start: number,
): number | undefined {
  if (src[start] !== "$" || src[start + 1] !== "{") return undefined;
  let i = start + 2;
  let depth = 1;
  const n = src.length;
  while (i < n && depth > 0) {
    const c = src[i]!;
    if (c === '"' || c === "'" || c === "`") {
      const quote = c;
      i += 1;
      while (i < n) {
        const ch = src[i]!;
        if (ch === "\\") {
          i += 2;
          continue;
        }
        if (ch === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (c === "{") depth += 1;
    else if (c === "}") depth -= 1;
    if (depth > 0) i += 1;
  }
  if (depth === 0) return i;
  return undefined;
}
