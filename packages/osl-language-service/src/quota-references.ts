import {
  createTextIndex,
  IdentifierSchema,
  scanProgramBlocksFlat,
  scanQuotaCells,
  skipTriviaLike,
  templateEscapeLength,
  skipTemplateExpression,
  type Span,
} from "@questra-ai/osl-core/portable";

// Visit native traversals, including those embedded in template expressions.
// Literal wording, escaped templates, annotations and comments are not code.
function* traversals(
  text: string,
  start: number,
  end: number,
): Generator<RegExpExecArray> {
  const member = /(?<![\w.])([A-Za-z]\w*)\.([A-Za-z]\w*)/y;
  for (let i = start; i < end;) {
    const next = skipTriviaLike(text, i);
    if (next > i) {
      if (text[i] === '"' || text[i] === "<") {
        for (let j = i + 1; j < next; j++) {
          const escape = templateEscapeLength(text, j);
          if (escape) {
            j += escape - 1;
            continue;
          }
          if ((text[j] === "$" || text[j] === "%") && text[j + 1] === "{") {
            const close = skipTemplateExpression(text, j + 2);
            if (close > next) break;
            yield* traversals(text, j + 2, close - 1);
            j = close - 1;
          }
        }
      }
      i = next;
      continue;
    }
    member.lastIndex = i;
    const match = member.exec(text);
    if (match) yield match;
    i = match ? member.lastIndex : i + 1;
  }
}

/** A static quota or cell name and its direct, same-document references. */
export function quotaReferences(
  text: string,
  offset: number,
  replacement?: string,
) {
  const blocks = scanProgramBlocksFlat(text);
  const index = createTextIndex(text);
  const opaque = blocks.flatMap((b) =>
    b.attributes.filter((a) => a.key === "annotations"),
  );
  const hits = [...traversals(text, 0, text.length)].filter(
    (m) => !opaque.some((a) => a.offset <= m.index && m.index < a.endOffset),
  );
  const contains = (s: Span) => s.start <= offset && offset <= s.end;
  for (const quota of blocks) {
    if (quota.kind !== "quota" || !quota.label || !quota.labelRange) continue;
    const uses = hits.filter((m) => m[1] === quota.label);
    const cells = scanQuotaCells(text, quota);
    for (const block of [quota, ...cells]) {
      if (!block.label || !block.labelRange) continue;
      const root = block === quota;
      const declaration = {
        start: index.offsetAt(block.labelRange.start),
        end: index.offsetAt(block.labelRange.end),
      };
      const spans = [declaration];
      for (const m of uses) {
        if (!root && m[2] !== block.label) continue;
        const start = m.index + (root ? 0 : quota.label.length + 1);
        spans.push({ start, end: start + block.label.length });
      }
      const origin = spans.find(contains);
      if (!origin) continue;
      const peers = root ? blocks : cells;
      if (
        replacement !== undefined &&
        (!IdentifierSchema.safeParse(replacement).success ||
          (!root && replacement === "cells") ||
          peers.some((p) => p !== block && p.label === replacement))
      )
        return undefined;
      return { origin, spans, name: block.label };
    }
  }
  return undefined;
}
