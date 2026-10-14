/**
 * Content is an HTML string with `${expression}` piping slots. The runtime
 * substitutes slot values at render time. Example:
 *   "What do you think about <strong>${Q1.selected.label}</strong>?"
 *
 * HTML rather than markdown is used because every downstream integration
 * platform (Decipher, ConfirmIt, Qualtrics, Alchemer, …) consumes HTML for
 * question/prompt/instruction content; emitting HTML up front avoids a
 * lossy markdown→HTML conversion at transpile time.
 *
 * Conventions:
 *   - Plain single-line text → no tags needed: "What is your age?"
 *   - Inline emphasis from the source → preserve as `<strong>`/`<em>`/`<u>`:
 *       "You consider these <em>least</em> motivating"
 *   - Multi-paragraph content → wrap each paragraph in `<p>…</p>`
 *       (no bare "\n\n" separators).
 *   - Soft line breaks within a single paragraph → `<br>`.
 *   - Pipe slots (`${…}`) are NOT escaped — they hold expression source,
 *     not user input. Substitution and HTML escaping happen at render time.
 *
 * Validation is intentionally permissive (any string). Compilers downstream
 * may sanitize or restrict the tag set; the AST itself does not.
 */
import { z } from "zod";
import { dynamicField } from "./dynamic-fields.ts";

export const ContentSchema = dynamicField(z.string(), {
  kind: "content",
  scope: "resource",
});
export type Content = z.infer<typeof ContentSchema>;

/**
 * Collect the inner source of every top-level `${...}` slot in content.
 * Brace-aware for nested `{}` and string literals inside slots.
 */
export function extractContentTemplateSlots(src: string): string[] {
  const out: string[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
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
