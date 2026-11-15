/**
 * Deterministic HCL source repairs applied before re-compiling.
 *
 * These are mechanical fixes for well-known invalid shapes that models
 * emit repeatedly. They run inside `compileHcl` so every consumer
 * (streaming block verify, final compile, snapshot ingest) self-heals.
 */
import { scanProgramSource } from "./scanner.ts";

const COMPUTE_ROOT_WHEN_ERROR =
  "cannot declare root `when`; computed properties are derived bindings, not presented resources";

const CONTENT_ATTRS = new Set([
  "content",
  "prompt",
  "label",
  "instructions",
  "message",
  "description",
  "alt",
]);

export function isComputeRootWhenCompileError(
  error: string | undefined,
): boolean {
  return error?.includes(COMPUTE_ROOT_WHEN_ERROR) ?? false;
}

export function isUnescapedContentQuoteError(
  error: string | undefined,
): boolean {
  if (!error) return false;
  return (
    /Invalid character/.test(error) &&
    /Missing newline after argument/.test(error)
  );
}

/**
 * Backslash-escape double quotes at template-slot depth 0 inside a content
 * string interior. Quotes inside `${…}` expression slots are left bare.
 */
export function escapeQuotesAtTemplateDepthZero(interior: string): string {
  let result = "";
  let i = 0;
  let slotDepth = 0;

  while (i < interior.length) {
    const ch = interior[i]!;

    if (ch === "\\" && interior[i + 1] === '"') {
      result += '\\"';
      i += 2;
      continue;
    }

    if (slotDepth === 0 && ch === "$" && interior[i + 1] === "{") {
      slotDepth = 1;
      result += "${";
      i += 2;
      continue;
    }

    if (slotDepth > 0) {
      if (ch === "{") slotDepth += 1;
      else if (ch === "}") slotDepth -= 1;
      result += ch;
      i += 1;
      continue;
    }

    if (ch === '"') {
      result += '\\"';
      i += 1;
      continue;
    }

    result += ch;
    i += 1;
  }

  return result;
}

const CONTENT_ATTR_LINE_RE =
  /^(\s*(?:content|prompt|label|instructions|message|description|alt)\s*=\s*)"(.*)$/;

/**
 * Escape unescaped HTML attribute quotes in content-typed attributes
 * (`content`, `prompt`, `label`, etc.) across the program, including
 * resources nested inside `forEach` blocks.
 *
 * Line-based so broken strings (where the scanner would stop at the first
 * inner `"`) are still fully repaired.
 */
export function escapeHtmlAttributeQuotes(hcl: string): string {
  const lines = hcl.split("\n");
  let changed = false;
  const out = lines.map((line) => {
    const repaired = repairContentAttributeLine(line);
    if (repaired !== line) changed = true;
    return repaired;
  });
  return changed ? out.join("\n") : hcl;
}

function repairContentAttributeLine(line: string): string {
  const match = line.match(CONTENT_ATTR_LINE_RE);
  if (!match) return line;

  const prefix = match[1]!;
  let rest = match[2] ?? "";
  let hasClosingQuote = false;
  if (rest.endsWith('"')) {
    hasClosingQuote = true;
    rest = rest.slice(0, -1);
  }

  const escaped = escapeQuotesAtTemplateDepthZero(rest);
  if (escaped === rest) return line;

  return `${prefix}"${escaped}${hasClosingQuote ? '"' : ""}`;
}

/**
 * Remove invalid root-level `when = …` attributes from every `compute`
 * block in `hcl`. Choice-level `when` inside nested `choice {}` blocks is
 * preserved — only direct body attributes on `compute` are stripped.
 */
export function stripComputeRootWhen(hcl: string): string {
  const removals = collectComputeRootWhenRemovals(hcl, 0, hcl.length);
  if (removals.length === 0) return hcl;

  const sorted = [...removals].sort((a, b) => b.start - a.start);
  let out = hcl;
  for (const { start, end } of sorted) {
    out = out.slice(0, start) + out.slice(end);
  }
  return out;
}

function collectComputeRootWhenRemovals(
  src: string,
  rangeStart: number,
  rangeEnd: number,
): Array<{ start: number; end: number }> {
  const slice = src.slice(rangeStart, rangeEnd);
  const blocks = scanProgramSource(slice);
  const removals: Array<{ start: number; end: number }> = [];

  for (const block of blocks) {
    if (block.kind === "compute") {
      for (const attr of block.attributes) {
        if (attr.key === "when") {
          removals.push(
            lineSpan(
              src,
              rangeStart + attr.offset,
              rangeStart + attr.endOffset,
            ),
          );
        }
      }
    }

    if (
      (block.kind === "forEach" || block.kind === "group") &&
      block.closeBraceOffset > block.openBraceOffset
    ) {
      removals.push(
        ...collectComputeRootWhenRemovals(
          src,
          rangeStart + block.openBraceOffset + 1,
          rangeStart + block.closeBraceOffset,
        ),
      );
    }
  }

  return removals;
}

/** Expand an attribute span to the full source line (including newline). */
function lineSpan(
  src: string,
  attrStart: number,
  attrEnd: number,
): { start: number; end: number } {
  let start = attrStart;
  while (start > 0 && src[start - 1] !== "\n" && src[start - 1] !== "\r") {
    start -= 1;
  }

  let end = attrEnd;
  while (end < src.length && (src[end] === " " || src[end] === "\t")) {
    end += 1;
  }
  if (src[end] === "\r") end += 1;
  if (src[end] === "\n") end += 1;

  return { start, end };
}
