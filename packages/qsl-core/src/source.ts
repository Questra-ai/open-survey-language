/** UTF-16 offsets, matching JavaScript strings and VS Code documents. */
export interface Span {
  start: number;
  end: number;
}
export interface Token extends Span {
  text: string;
  kind: "word" | "string" | "symbol" | "comment";
}
export interface Attribute extends Span {
  key: string;
  keySpan: Span;
  valueSpan: Span;
}
export interface Block extends Span {
  kind: string;
  kindSpan: Span;
  name?: string;
  nameSpan?: Span;
  bodyStart: number;
  closed: boolean;
  attributes: Attribute[];
}

/** A tolerant range layer, not the semantic parser. HCL itself is parsed by hcl2json. */
export function tokenize(source: string): Token[] {
  const result: Token[] = [];
  let i = 0;
  const add = (start: number, kind: Token["kind"]) =>
    result.push({ start, end: i, text: source.slice(start, i), kind });
  while (i < source.length) {
    if (/\s/.test(source[i]!)) {
      i++;
      continue;
    }
    const start = i;
    if (source[i] === "#" || source.slice(i, i + 2) === "//") {
      while (i < source.length && source[i] !== "\n") i++;
      add(start, "comment");
    } else if (source.slice(i, i + 2) === "/*") {
      const end = source.indexOf("*/", i + 2);
      i = end < 0 ? source.length : end + 2;
      add(start, "comment");
    } else if (source[i] === '"') {
      i++;
      while (i < source.length) {
        if (source[i] === "\\") {
          i = Math.min(i + 2, source.length);
          continue;
        }
        if (source[i++] === '"') break;
      }
      add(start, "string");
    } else if (source.slice(i, i + 2) === "<<") {
      const header = /^<<-?([A-Za-z][A-Za-z0-9_]*)[^\S\n]*\r?\n/.exec(
        source.slice(i),
      );
      if (!header) {
        i++;
        add(start, "symbol");
        continue;
      }
      i += header[0].length;
      while (i < source.length) {
        const end = source.indexOf("\n", i);
        const limit = end < 0 ? source.length : end;
        const line = source.slice(i, limit).trim();
        i = end < 0 ? source.length : end + 1;
        if (line === header[1]) break;
      }
      add(start, "string");
    } else if (/[A-Za-z_]/.test(source[i]!)) {
      while (i < source.length && /[A-Za-z0-9_-]/.test(source[i]!)) i++;
      add(start, "word");
    } else {
      i++;
      add(start, "symbol");
    }
  }
  return result;
}

export function scan(source: string): Block[] {
  const tokens = tokenize(source).filter((t) => t.kind !== "comment");
  const blocks: Block[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const kind = tokens[i]!;
    if (kind.kind !== "word") continue;
    const label = tokens[i + 1]?.kind === "string" ? tokens[i + 1] : undefined;
    const openIndex = i + (label ? 2 : 1);
    const open = tokens[openIndex];
    if (open?.text !== "{") continue;
    const block: Block = {
      kind: kind.text,
      kindSpan: kind,
      start: kind.start,
      end: source.length,
      name: label?.text.slice(1, -1),
      nameSpan: label,
      bodyStart: open.end,
      closed: false,
      attributes: [],
    };
    let depth = 1;
    for (i = openIndex + 1; i < tokens.length; i++) {
      const token = tokens[i]!;
      if (token.kind === "symbol" && ["}", "]"].includes(token.text)) depth--;
      if (depth === 0) {
        block.end = token.end;
        block.closed = true;
        break;
      }
      if (
        depth === 1 &&
        token.kind === "word" &&
        tokens[i + 1]?.text === "=" &&
        tokens[i + 2]?.text !== "="
      ) {
        const value = tokens[i + 2];
        block.attributes.push({
          key: token.text,
          keySpan: token,
          start: token.start,
          end: value?.end ?? token.end,
          valueSpan: {
            start: value?.start ?? tokens[i + 1]!.end,
            end: value?.end ?? tokens[i + 1]!.end,
          },
        });
      }
      if (token.kind === "symbol" && ["{", "["].includes(token.text)) depth++;
    }
    for (let a = 0; a < block.attributes.length; a++) {
      const attribute = block.attributes[a]!;
      attribute.end =
        block.attributes[a + 1]?.start ??
        (block.closed ? block.end - 1 : block.end);
      attribute.valueSpan.end = attribute.end;
    }
    blocks.push(block);
  }
  return blocks;
}

export function positionAt(
  source: string,
  offset: number,
): { line: number; character: number } {
  const text = source.slice(0, Math.max(0, Math.min(source.length, offset)));
  const lines = text.split("\n");
  return { line: lines.length - 1, character: lines.at(-1)!.length };
}

export function offsetAt(
  source: string,
  line: number,
  character: number,
): number {
  const lines = source.split("\n");
  return (
    lines.slice(0, line).reduce((sum, value) => sum + value.length + 1, 0) +
    character
  );
}
