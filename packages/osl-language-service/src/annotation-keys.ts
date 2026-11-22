import { OSL_ANNOTATION_KEYS } from "@questra-ai/osl-core/portable";

/** A top-level key of an `annotations` object, as written (quotes included). */
export type AnnotationKeyToken = { key: string; start: number; end: number };

/**
 * Where `offset` sits in an `annotations = { ... }` value that starts at
 * `start`: the top-level key under or before the cursor, if the cursor is at
 * a key position of the outermost object. Nested objects, lists, strings and
 * comments are skipped, so only the element's own keys are offered.
 */
export function annotationKeyAt(
  text: string,
  start: number,
  end: number,
  offset: number,
): AnnotationKeyToken | undefined {
  let depth = 0;
  let expectKey = false;
  let i = start;
  // Skips a span the cursor cannot complete or hover a key in.
  const skipTo = (next: number): boolean => {
    if (offset > i && offset < next) return false;
    i = next;
    return true;
  };
  while (i < end) {
    const c = text[i]!;
    if (depth === 1 && expectKey && /["A-Za-z0-9_]/.test(c)) {
      if (i > offset) break;
      const tokenEnd = keyTokenEnd(text, i, end);
      if (offset <= tokenEnd)
        return { key: text.slice(i, tokenEnd), start: i, end: tokenEnd };
      expectKey = false;
      i = tokenEnd;
      continue;
    }
    if (i >= offset) break;
    if (c === "#" || (c === "/" && text[i + 1] === "/")) {
      const newline = text.indexOf("\n", i);
      if (!skipTo(newline < 0 ? end : newline)) return undefined;
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      const close = text.indexOf("*/", i + 2);
      if (!skipTo(close < 0 ? end : close + 2)) return undefined;
      continue;
    }
    if (c === '"') {
      if (!skipTo(keyTokenEnd(text, i, end))) return undefined;
      continue;
    }
    if (c === "{" || c === "[" || c === "(") {
      depth += 1;
      expectKey = depth === 1 && c === "{";
    } else if (c === "}" || c === "]" || c === ")") {
      depth -= 1;
      if (depth === 0) return undefined;
    } else if (depth === 1 && (c === "," || c === "\n")) {
      expectKey = true;
    }
    i += 1;
  }
  return depth === 1 && expectKey
    ? { key: "", start: offset, end: offset }
    : undefined;
}

/** End of a key token: a quoted string (single line) or a bare identifier. */
function keyTokenEnd(text: string, i: number, end: number): number {
  if (text[i] === '"') {
    let j = i + 1;
    while (j < end && text[j] !== '"' && text[j] !== "\n")
      j += text[j] === "\\" ? 2 : 1;
    return text[j] === '"' ? j + 1 : j;
  }
  let j = i;
  while (j < end && /[A-Za-z0-9_.\/-]/.test(text[j]!)) j += 1;
  return j;
}

/** The unquoted key a token names, or what has been typed of it so far. */
export function annotationKeyName(token: string): string {
  return token.replace(/^"/, "").replace(/"$/, "");
}

/** Markdown describing one of the keys the specification defines. */
export function oslAnnotationKeyMarkdown(
  key: keyof typeof OSL_ANNOTATION_KEYS,
): string {
  const spec = OSL_ANNOTATION_KEYS[key];
  return `**annotations["${key}"]**: ${spec.value}\n\n${spec.description}\n\nA host may ignore it; the verifier checks only the key.`;
}
