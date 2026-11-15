import type {
  CompletionItem,
  Diagnostic,
  DocumentSymbol,
  Hover,
  Location,
  MarkdownContent,
  Position,
  Range,
} from "@questra-ai/osl-core/contracts";

export type {
  CompletionItem,
  Diagnostic,
  DocumentSymbol,
  Hover,
  Location,
  MarkdownContent,
  Position,
  Range,
} from "@questra-ai/osl-core/contracts";

export type CompletionItemKind =
  | "text"
  | "keyword"
  | "field"
  | "property"
  | "variable"
  | "function"
  | "snippet"
  | "value";

export type LanguageServiceContract<TDocument, TProgram> = {
  parse(text: string): Promise<{
    document: TDocument;
    diagnostics: Diagnostic[];
    program?: TProgram;
  }>;
  diagnose(document: TDocument): Diagnostic[];
  complete(document: TDocument, position: Position): CompletionItem[];
  hover(document: TDocument, position: Position): Hover | undefined;
  definition(document: TDocument, position: Position): Location | undefined;
  documentSymbols(document: TDocument): DocumentSymbol[];
  references?(document: TDocument, position: Position): Location[];
};

export type TextIndex = {
  lineStarts: number[];
  positionAt(offset: number): Position;
  offsetAt(position: Position): number;
  lineText(line: number): string;
  range(startOffset: number, endOffset: number): Range;
};

export function createTextIndex(text: string): TextIndex {
  const lineStarts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") lineStarts.push(i + 1);
  }

  const index: TextIndex = {
    lineStarts,
    positionAt(offset: number): Position {
      let line = 0;
      for (let i = 1; i < lineStarts.length; i++) {
        if (lineStarts[i]! > offset) break;
        line = i;
      }
      return { line, character: offset - (lineStarts[line] ?? 0) };
    },
    offsetAt(position: Position): number {
      const lineStart = lineStarts[position.line] ?? 0;
      return lineStart + position.character;
    },
    lineText(line: number): string {
      const start = lineStarts[line] ?? 0;
      const end = lineStarts[line + 1] ?? text.length;
      return text.slice(start, end).replace(/\n$/, "");
    },
    range(startOffset: number, endOffset: number): Range {
      return {
        start: index.positionAt(startOffset),
        end: index.positionAt(endOffset),
      };
    },
  };

  return index;
}

export function offsetAt(index: TextIndex, position: Position): number {
  return index.offsetAt(position);
}

export function positionAt(index: TextIndex, offset: number): Position {
  return index.positionAt(offset);
}

export function rangeFromPosition(start: Position, end?: Position): Range {
  return { start, end: end ?? start };
}

export function containsPosition(range: Range, position: Position): boolean {
  if (position.line < range.start.line || position.line > range.end.line)
    return false;
  if (
    position.line === range.start.line &&
    position.character < range.start.character
  ) {
    return false;
  }
  if (
    position.line === range.end.line &&
    position.character > range.end.character
  ) {
    return false;
  }
  return true;
}

export function wordAtPosition(
  text: string,
  position: Position,
): { word: string; range: Range } | undefined {
  const index = createTextIndex(text);
  const offset = index.offsetAt(position);

  const identPattern = /[A-Za-z_][A-Za-z0-9_.]*/g;
  let match: RegExpExecArray | null;
  while ((match = identPattern.exec(text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    if (offset >= start && offset <= end) {
      const segments = match[0].split(".");
      let segStart = start;
      for (const segment of segments) {
        const segEnd = segStart + segment.length;
        if (offset >= segStart && offset <= segEnd) {
          return {
            word: segment,
            range: index.range(segStart, segEnd),
          };
        }
        segStart = segEnd + 1;
      }
    }
  }
  return undefined;
}
