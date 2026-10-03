import { createTextIndex, type HclParser } from "@qsl/core/portable";
import {
  parseQuestraDocument,
  scanQuestraDocument,
  completeQuestra,
  hoverQuestra,
  documentSymbolsQuestra,
  definitionQuestra,
  referencesQuestra,
} from "./language-service.ts";
export * from "./language-service.ts";
export { hclAttributesForKind } from "./hcl-attributes.ts";
export interface Span {
  start: number;
  end: number;
}
export function createLanguageService(parser: HclParser) {
  const offsets = (
    text: string,
    range: import("@qsl/core/contracts").Range,
  ) => {
    const index = createTextIndex(text);
    return {
      start: index.offsetAt(range.start),
      end: index.offsetAt(range.end),
    };
  };
  return {
    async diagnostics(text: string) {
      const document = await parseQuestraDocument(text, {}, parser);
      return {
        program: document.program,
        diagnostics: document.diagnostics.map((d) => ({
          ...d,
          ...offsets(text, d.range),
        })),
      };
    },
    completions(text: string, offset: number) {
      const index = createTextIndex(text);
      const document = scanQuestraDocument(text);
      const prefix =
        /[A-Za-z_][A-Za-z0-9_]*$/.exec(text.slice(0, offset))?.[0] ?? "";
      return completeQuestra(document, index.positionAt(offset))
        .filter((c) => !prefix || c.label.startsWith(prefix))
        .map((c) => ({
          ...c,
          detail:
            c.detail ??
            (typeof c.documentation === "string"
              ? c.documentation
              : c.documentation?.value) ??
            "",
          insertText: c.insertText ?? c.label,
          ...(c.replacementRange
            ? offsets(text, c.replacementRange)
            : { start: offset - prefix.length, end: offset }),
        }));
    },
    hover(text: string, offset: number) {
      const index = createTextIndex(text);
      const h = hoverQuestra(
        scanQuestraDocument(text),
        index.positionAt(offset),
      );
      return h
        ? {
            markdown: h.contents.value,
            ...(h.range
              ? offsets(text, h.range)
              : { start: offset, end: offset }),
          }
        : undefined;
    },
    symbols(text: string) {
      return documentSymbolsQuestra(scanQuestraDocument(text)).map((s) => ({
        name: s.name,
        detail: s.detail ?? "",
        ...offsets(text, s.range),
        selection: offsets(text, s.selectionRange ?? s.range),
      }));
    },
    definition(text: string, offset: number) {
      return definitionQuestra(
        scanQuestraDocument(text),
        createTextIndex(text).positionAt(offset),
      );
    },
    references(text: string, offset: number) {
      return referencesQuestra(
        scanQuestraDocument(text),
        createTextIndex(text).positionAt(offset),
      );
    },
  };
}
