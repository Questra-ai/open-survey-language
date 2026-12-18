/**
 * HCL source scanner — finds resource block declarations in source order.
 * We use this to recover document order across kinds, since `hcl2json`
 * groups blocks by kind and loses interleaving.
 *
 * A block is detected as `<keyword>` or `<keyword> "Label"` immediately
 * followed by `{`. Strings, comments (`#`, `//`, block comments), and
 * heredocs are skipped so keywords inside content don't false-match.
 *
 * Nested-body resources (`page`, `group`, `forEach`) nest other resources. Their
 * bodies are scanned recursively and children land on
 * `ScannedBlock.children`, preserving cross-kind order inside the parent
 * the same way the top-level scan preserves it across the program.
 */
import { createTextIndex, type Range } from "../source.ts";
import { RESOURCE_KINDS } from "../resources/index.ts";
import { isNestedBodyKind } from "../resources/nested-body.ts";
import { templateEscapeLength } from "../shared/content.ts";
import { unescapeHclString } from "./interp.ts";

export type ScannedBlock = {
  kind: string;
  label?: string;
  offset: number;
  /**
   * Children of nested-body blocks (`page`, `group`, `forEach`); undefined for
   * kinds that don't nest other resources. Populated by recursing into
   * the parent's brace range.
   */
  children?: ScannedBlock[];
};

export type ScannedAttribute = {
  key: string;
  offset: number;
  endOffset: number;
  valueOffset?: number;
  range: Range;
  keyRange: Range;
  valueRange?: Range;
};

export type ScannedSourceBlock = {
  kind: string;
  label?: string;
  offset: number;
  endOffset: number;
  openBraceOffset: number;
  closeBraceOffset: number;
  range: Range;
  kindRange: Range;
  labelRange?: Range;
  bodyRange: Range;
  attributes: ScannedAttribute[];
};

const ALL_KINDS: ReadonlySet<string> = new Set(
  RESOURCE_KINDS.map((k) => k.kind),
);
const BLOCK_RE =
  /^([A-Za-z][A-Za-z0-9_]*)([ \t]+"((?:\\.|[^"\\])*)")?[ \t\r\n]*\{/;

export function scanTopLevelBlocks(src: string): ScannedBlock[] {
  return scanBlocksInRange(src, 0, src.length);
}

/**
 * Scan resource block declarations within `[start, end)` of `src`. Emits
 * blocks at LOCAL depth 0 (relative to the supplied range), so callers
 * recurse into a parent block's brace interior to find its child blocks.
 *
 * For nested-body blocks (`page`, `group`, `forEach`) the scanner descends into
 * the body and stores the children on `block.children`, then jumps `i`
 * past the closing brace so the outer scan continues cleanly. For every
 * other kind we open the block (depth++),
 * let trivia/string skipping plus depth tracking carry us past nested
 * attribute object literals (`{ ... }`) until the matching `}` decrements
 * depth back.
 */
function scanBlocksInRange(
  src: string,
  start: number,
  end: number,
): ScannedBlock[] {
  const out: ScannedBlock[] = [];
  let i = start;
  let depth = 0;

  while (i < end) {
    const skipped = skipTriviaLike(src, i);
    if (skipped !== i) {
      i = Math.min(skipped, end);
      continue;
    }

    const c = src[i]!;

    if (c === "{") {
      depth += 1;
      i += 1;
      continue;
    }
    if (c === "}") {
      depth -= 1;
      i += 1;
      continue;
    }

    if (depth === 0 && /[A-Za-z]/.test(c)) {
      // Boundary check: must follow whitespace, `}`, or BOF/range start.
      const prev = i === start ? "\n" : src[i - 1]!;
      if (/\s/.test(prev) || prev === "}") {
        const tail = src.slice(i, end);
        const m = tail.match(BLOCK_RE);
        if (m && ALL_KINDS.has(m[1]!)) {
          // Only treat as a block if the matched keyword is a known kind;
          // arbitrary attribute identifiers (`locale = ...`) shouldn't
          // confuse the scanner because `=` rules them out — the `\{`
          // anchor in the regex only matches when the next non-space
          // char is `{`.
          const kind = m[1]!;
          const label =
            m[3] !== undefined ? unescapeHclString(m[3]) : undefined;
          const openBraceRelative = m[0].lastIndexOf("{");
          const openBraceOffset = i + openBraceRelative;

          if (isNestedBodyKind(kind)) {
            // Resolve the matching close brace and recurse into the body
            // so child blocks are recovered in document order.
            const closeBraceOffset = findMatchingBrace(src, openBraceOffset);
            if (closeBraceOffset !== -1) {
              const children = scanBlocksInRange(
                src,
                openBraceOffset + 1,
                closeBraceOffset,
              );
              out.push({
                kind,
                ...(label !== undefined ? { label } : {}),
                offset: i,
                children,
              });
              i = closeBraceOffset + 1;
              continue;
            }
            // Unterminated nested body (still-streaming source). Fall
            // through to the plain block handling so the partial scan
            // stays best-effort.
          }

          out.push({
            kind,
            ...(label !== undefined ? { label } : {}),
            offset: i,
          });
          i += m[0].length; // skip past the matched `{`
          depth += 1;
          continue;
        }
      }
    }
    i += 1;
  }
  return out;
}

export function scanProgramSource(src: string): ScannedSourceBlock[] {
  return scanSourceBlocks(src, ALL_KINDS);
}

export function scanQuotaCells(
  src: string,
  quota: ScannedSourceBlock,
): ScannedSourceBlock[] {
  return scanSourceBlocks(
    src,
    new Set(["cell"]),
    quota.openBraceOffset + 1,
    quota.closeBraceOffset,
  );
}

function scanSourceBlocks(
  src: string,
  kinds: ReadonlySet<string>,
  start = 0,
  n = src.length,
): ScannedSourceBlock[] {
  const index = createTextIndex(src);
  const out: ScannedSourceBlock[] = [];
  let i = start;
  let depth = 0;

  while (i < n) {
    const c = src[i]!;
    const skipped = skipTriviaLike(src, i);
    if (skipped !== i) {
      i = skipped;
      continue;
    }

    if (c === "{") {
      depth += 1;
      i += 1;
      continue;
    }
    if (c === "}") {
      depth -= 1;
      i += 1;
      continue;
    }

    if (depth === 0 && /[A-Za-z]/.test(c)) {
      const prev = i === 0 ? "\n" : src[i - 1]!;
      if (/\s/.test(prev) || prev === "}") {
        const m = src.slice(i).match(BLOCK_RE);
        if (m && kinds.has(m[1]!)) {
          const kind = m[1]!;
          const openBraceRelative = m[0].lastIndexOf("{");
          const openBraceOffset = i + openBraceRelative;
          const closeBraceOffset = findMatchingBrace(src, openBraceOffset);
          const endOffset =
            closeBraceOffset === -1
              ? Math.min(n, openBraceOffset + 1)
              : closeBraceOffset + 1;
          const label =
            m[3] !== undefined ? unescapeHclString(m[3]) : undefined;
          const rawLabelStart =
            m[3] !== undefined ? i + m[0].indexOf('"') + 1 : undefined;

          out.push({
            kind,
            ...(label !== undefined ? { label } : {}),
            offset: i,
            endOffset,
            openBraceOffset,
            closeBraceOffset:
              closeBraceOffset === -1 ? openBraceOffset : closeBraceOffset,
            range: index.range(i, endOffset),
            kindRange: index.range(i, i + kind.length),
            ...(rawLabelStart !== undefined && m[3] !== undefined
              ? {
                  labelRange: index.range(
                    rawLabelStart,
                    rawLabelStart + m[3].length,
                  ),
                }
              : {}),
            bodyRange: index.range(
              Math.min(n, openBraceOffset + 1),
              closeBraceOffset === -1
                ? Math.min(n, openBraceOffset + 1)
                : closeBraceOffset,
            ),
            attributes: scanBlockAttributes(
              src,
              Math.min(n, openBraceOffset + 1),
              closeBraceOffset === -1 ? n : closeBraceOffset,
              index,
            ),
          });

          i = Math.max(endOffset, i + m[0].length);
          continue;
        }
      }
    }
    i += 1;
  }

  return out;
}

/**
 * Attributes written at the top level of the source, outside every block.
 * A survey is made of elements only, so each of these is misplaced.
 */
export function scanTopLevelAttributes(src: string): ScannedAttribute[] {
  return scanBlockAttributes(src, 0, src.length, createTextIndex(src));
}

export function scanBlockAttributes(
  src: string,
  startOffset: number,
  endOffset: number,
  index: ReturnType<typeof createTextIndex>,
): ScannedAttribute[] {
  const attrs: ScannedAttribute[] = [];
  let i = startOffset;
  let depth = 0;

  while (i < endOffset) {
    const skipped = skipTriviaLike(src, i);
    if (skipped !== i) {
      i = Math.min(skipped, endOffset);
      continue;
    }

    const c = src[i]!;
    if (c === "{" || c === "[" || c === "(") {
      depth += 1;
      i += 1;
      continue;
    }
    if (c === "}" || c === "]" || c === ")") {
      depth = Math.max(0, depth - 1);
      i += 1;
      continue;
    }

    if (depth === 0 && c === '"') {
      // Quoted object key (`"ui/component" = ...`), as used by opaque maps.
      const m = src
        .slice(i, endOffset)
        .match(/^("(?:[^"\\\n]|\\.)*")[ \t]*=(?!=)/);
      let key: string | undefined;
      try {
        key = m ? (JSON.parse(m[1]!) as string) : undefined;
      } catch {
        key = undefined;
      }
      if (m && key !== undefined) {
        const valueOffset = i + m[0].length;
        const valueStart = skipInlineWhitespace(src, valueOffset, endOffset);
        const valueEnd = scanAttributeValueEnd(src, valueStart, endOffset);
        attrs.push({
          key,
          offset: i,
          endOffset: valueEnd,
          valueOffset: valueStart,
          range: index.range(i, valueEnd),
          keyRange: index.range(i, i + m[1]!.length),
          valueRange: index.range(valueStart, valueEnd),
        });
        i = Math.max(valueEnd, i + m[0].length);
        continue;
      }
    }

    if (depth === 0 && /[A-Za-z_]/.test(c)) {
      const m = src
        .slice(i, endOffset)
        .match(/^([A-Za-z_][A-Za-z0-9_]*)[ \t]*=/);
      if (m) {
        const key = m[1]!;
        const valueOffset = i + m[0].length;
        const valueStart = skipInlineWhitespace(src, valueOffset, endOffset);
        const valueEnd = scanAttributeValueEnd(src, valueStart, endOffset);
        attrs.push({
          key,
          offset: i,
          endOffset: valueEnd,
          valueOffset: valueStart,
          range: index.range(i, valueEnd),
          keyRange: index.range(i, i + key.length),
          valueRange: index.range(valueStart, valueEnd),
        });
        i = Math.max(valueEnd, i + m[0].length);
        continue;
      }
    }

    i += 1;
  }

  return attrs;
}

export function scanAttributeValueEnd(
  src: string,
  startOffset: number,
  endOffset: number,
): number {
  let i = startOffset;
  let depth = 0;
  while (i < endOffset) {
    const skipped = skipTriviaLike(src, i);
    if (skipped !== i) {
      i = Math.min(skipped, endOffset);
      continue;
    }

    const c = src[i]!;
    if (c === "{" || c === "[" || c === "(") {
      depth += 1;
      i += 1;
      continue;
    }
    if (c === "}" || c === "]" || c === ")") {
      if (depth === 0) return i;
      depth -= 1;
      i += 1;
      continue;
    }
    if (depth === 0 && (c === "\n" || c === "\r" || c === ",")) return i;
    i += 1;
  }
  return endOffset;
}

/**
 * Walk forward from an open-brace offset and return the offset of its
 * matching close brace. Returns `-1` if the closing brace is not in the
 * source — i.e. the block is unterminated (typical for a partial,
 * still-streaming source).
 *
 * Exported so streaming consumers can ask "is the in-flight block
 * complete?" without re-implementing the trivia/string/heredoc
 * skipping rules.
 */
export function findMatchingBrace(
  src: string,
  openBraceOffset: number,
): number {
  let i = openBraceOffset + 1;
  let depth = 1;
  while (i < src.length) {
    const skipped = skipTriviaLike(src, i);
    if (skipped !== i) {
      i = skipped;
      continue;
    }

    const c = src[i]!;
    if (c === "{") depth += 1;
    else if (c === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

function skipInlineWhitespace(
  src: string,
  offset: number,
  endOffset: number,
): number {
  let i = offset;
  while (i < endOffset && (src[i] === " " || src[i] === "\t")) i += 1;
  return i;
}

function skipQuotedTemplate(src: string, offset: number): number {
  let i = offset + 1;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === "\\") {
      i += 2;
      continue;
    }
    // `$${` and `%%{` are literal text: what follows is not an expression, so
    // a `//`, `#` or quote in it is wording, not a comment or a string.
    const escape = templateEscapeLength(src, i);
    if (escape) {
      i += escape;
      continue;
    }
    if (ch === "$" && src[i + 1] === "{") {
      i = skipTemplateExpression(src, i + 2);
      continue;
    }
    if (ch === '"') return i + 1;
    i += 1;
  }
  return src.length;
}

export function skipTemplateExpression(src: string, offset: number): number {
  let i = offset;
  let depth = 1;
  let quoteChar: '"' | "'" | undefined;

  while (i < src.length) {
    const ch = src[i]!;

    if (quoteChar) {
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === quoteChar) quoteChar = undefined;
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quoteChar = ch;
      i += 1;
      continue;
    }

    if (ch === "#" || (ch === "/" && src[i + 1] === "/")) {
      while (i < src.length && src[i] !== "\n") i += 1;
      continue;
    }

    if (ch === "/" && src[i + 1] === "*") {
      i += 2;
      while (i < src.length - 1 && !(src[i] === "*" && src[i + 1] === "/")) {
        i += 1;
      }
      i = Math.min(src.length, i + 2);
      continue;
    }

    if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      i += 1;
      if (depth === 0) return i;
      continue;
    }
    i += 1;
  }

  return src.length;
}

export type ScannedUnknownBlock = {
  kind: string;
  label?: string;
  kindRange: Range;
};

/**
 * Find block declarations that look like resources but use an unknown kind
 * (such as a `question` block). Scans top-level blocks and
 * resources nested directly inside nested-body blocks (`page`, `group`, `forEach`).
 */
export function scanUnknownResourceBlocks(src: string): ScannedUnknownBlock[] {
  const index = createTextIndex(src);
  const out: ScannedUnknownBlock[] = [];
  collectUnknownBlocksInRange(src, 0, src.length, index, out);
  return out;
}

/**
 * Flat scan of every resource block in source order, including bodies of
 * nested resources (`page`, `group`, `forEach`). Offsets and ranges refer to the
 * full source string.
 */
export function scanProgramBlocksFlat(src: string): ScannedSourceBlock[] {
  const topLevel = scanProgramSource(src);
  const flat: ScannedSourceBlock[] = [];
  for (const block of topLevel) {
    flat.push(block);
    if (
      isNestedBodyKind(block.kind) &&
      block.closeBraceOffset > block.openBraceOffset
    ) {
      const bodyStart = block.openBraceOffset + 1;
      const bodyEnd = block.closeBraceOffset;
      const bodySlice = src.slice(bodyStart, bodyEnd);
      const bodyIndex = createTextIndex(bodySlice);
      const nested = scanProgramBlocksFlat(bodySlice);
      for (const child of nested) {
        flat.push(shiftScannedSourceBlock(child, bodyStart, src, bodyIndex));
      }
    }
  }
  return flat;
}

function shiftScannedSourceBlock(
  block: ScannedSourceBlock,
  by: number,
  src: string,
  sliceIndex: ReturnType<typeof createTextIndex>,
): ScannedSourceBlock {
  const index = createTextIndex(src);
  const rangeAt = (start: number, end: number): Range =>
    index.range(start + by, end + by);

  return {
    ...block,
    offset: block.offset + by,
    endOffset: block.endOffset + by,
    openBraceOffset: block.openBraceOffset + by,
    closeBraceOffset: block.closeBraceOffset + by,
    range: rangeAt(block.offset, block.endOffset),
    kindRange: rangeAt(block.offset, block.offset + block.kind.length),
    ...(block.labelRange
      ? {
          labelRange: rangeAt(
            sliceIndex.offsetAt(block.labelRange.start),
            sliceIndex.offsetAt(block.labelRange.end),
          ),
        }
      : {}),
    bodyRange: rangeAt(block.openBraceOffset + 1, block.closeBraceOffset),
    attributes: block.attributes.map((attr) => ({
      ...attr,
      offset: attr.offset + by,
      endOffset: attr.endOffset + by,
      ...(attr.valueOffset !== undefined
        ? { valueOffset: attr.valueOffset + by }
        : {}),
      range: rangeAt(attr.offset, attr.endOffset),
      keyRange: rangeAt(attr.offset, attr.offset + attr.key.length),
      ...(attr.valueOffset !== undefined
        ? { valueRange: rangeAt(attr.valueOffset, attr.endOffset) }
        : {}),
    })),
  };
}

function collectUnknownBlocksInRange(
  src: string,
  start: number,
  end: number,
  index: ReturnType<typeof createTextIndex>,
  out: ScannedUnknownBlock[],
): void {
  let i = start;
  let depth = 0;

  while (i < end) {
    const skipped = skipTriviaLike(src, i);
    if (skipped !== i) {
      i = Math.min(skipped, end);
      continue;
    }

    const c = src[i]!;
    if (c === "{") {
      depth += 1;
      i += 1;
      continue;
    }
    if (c === "}") {
      depth -= 1;
      i += 1;
      continue;
    }

    if (depth === 0 && /[A-Za-z]/.test(c)) {
      const prev = i === start ? "\n" : src[i - 1]!;
      if (/\s/.test(prev) || prev === "}") {
        const tail = src.slice(i, end);
        const m = tail.match(BLOCK_RE);
        if (m) {
          const kind = m[1]!;
          const openBraceRelative = m[0].lastIndexOf("{");
          const openBraceOffset = i + openBraceRelative;
          const closeBraceOffset = findMatchingBrace(src, openBraceOffset);
          const label =
            m[3] !== undefined ? unescapeHclString(m[3]) : undefined;

          if (!ALL_KINDS.has(kind)) {
            out.push({
              kind,
              ...(label !== undefined ? { label } : {}),
              kindRange: index.range(i, i + kind.length),
            });
            i =
              closeBraceOffset === -1
                ? Math.min(end, openBraceOffset + 1)
                : closeBraceOffset + 1;
            continue;
          }

          if (isNestedBodyKind(kind) && closeBraceOffset !== -1) {
            collectUnknownBlocksInRange(
              src,
              openBraceOffset + 1,
              closeBraceOffset,
              index,
              out,
            );
            i = closeBraceOffset + 1;
            continue;
          }

          i =
            closeBraceOffset === -1
              ? Math.min(end, openBraceOffset + 1)
              : closeBraceOffset + 1;
          continue;
        }
      }
    }

    i += 1;
  }
}

export function skipTriviaLike(src: string, offset: number): number {
  const c = src[offset];
  if (c === undefined) return offset;

  if (c === "#" || (c === "/" && src[offset + 1] === "/")) {
    let i = offset;
    while (i < src.length && src[i] !== "\n") i += 1;
    return i;
  }

  if (c === "/" && src[offset + 1] === "*") {
    let i = offset + 2;
    while (i < src.length - 1 && !(src[i] === "*" && src[i + 1] === "/"))
      i += 1;
    return Math.min(src.length, i + 2);
  }

  if (c === '"') {
    return skipQuotedTemplate(src, offset);
  }

  if (c === "<" && src[offset + 1] === "<") {
    const m = src.slice(offset).match(/^<<-?[ \t]*([A-Za-z_][A-Za-z0-9_]*)/);
    if (m) {
      const tag = m[1]!;
      const bodyOffset = offset + m[0].length;
      const rest = src.slice(bodyOffset);
      const endRe = new RegExp("\\n[ \\t]*" + tag + "(?:\\s|$)");
      const found = rest.search(endRe);
      if (found === -1) return src.length;
      return bodyOffset + found + tag.length + 1;
    }
  }

  return offset;
}
