import { quotaReferences } from "./quota-references.ts";
import type { DocumentSymbol } from "@questra-ai/osl-core/contracts";
import { createTextIndex, type HclParser } from "@questra-ai/osl-core/portable";
import {
  parseOslDocument,
  scanOslDocument,
  completeOsl,
  hoverOsl,
  documentSymbolsOsl,
  definitionOsl,
  referencesOsl,
} from "./language-service.ts";
export * from "./language-service.ts";
export { hclAttributesForKind } from "./hcl-attributes.ts";
export interface Span {
  start: number;
  end: number;
}
export function createLanguageService(parser: HclParser) {
  // Keep synchronous provider APIs; use exact-source semantic analysis when available.
  const documents = new Map<
    string,
    import("./language-service.ts").OslDocument
  >();
  const documentFor = (text: string) =>
    documents.get(text) ?? scanOslDocument(text);

  const offsets = (
    text: string,
    range: import("@questra-ai/osl-core/contracts").Range,
  ) => {
    const index = createTextIndex(text);
    return {
      start: index.offsetAt(range.start),
      end: index.offsetAt(range.end),
    };
  };
  return {
    async diagnostics(
      text: string,
      options: {
        /** Translation files checked together with the definition. */
        translations?: ReadonlyArray<
          import("@questra-ai/osl-core/portable").TranslationFile
        >;
      } = {},
    ) {
      const document = await parseOslDocument(text, {}, parser, options);
      documents.set(text, document);
      if (documents.size > 8) documents.delete(documents.keys().next().value!);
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
      const document = documentFor(text);
      const prefix =
        /[A-Za-z_][A-Za-z0-9_]*$/.exec(text.slice(0, offset))?.[0] ?? "";
      // An item with its own replacement range already matches what is typed.
      return completeOsl(document, index.positionAt(offset))
        .filter(
          (c) => !prefix || c.replacementRange || c.label.startsWith(prefix),
        )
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
      const h = hoverOsl(documentFor(text), index.positionAt(offset));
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
      // Elements nested in a page, group or loop follow their container.
      const elements = (symbol: DocumentSymbol): DocumentSymbol[] => [
        symbol,
        ...(symbol.children ?? [])
          .filter((child) => child.kind === "object")
          .flatMap(elements),
      ];
      return documentSymbolsOsl(documentFor(text))
        .flatMap(elements)
        .map((s) => ({
          name: s.name,
          detail: s.detail ?? "",
          ...offsets(text, s.range),
          selection: offsets(text, s.selectionRange ?? s.range),
        }));
    },
    definition(text: string, offset: number) {
      return definitionOsl(
        documentFor(text),
        createTextIndex(text).positionAt(offset),
      );
    },
    // Only offer rename after checking this exact source. Ambiguous or
    // unresolved declarations make editing by name unsafe.
    quotaRename(text: string, offset: number, replacement?: string) {
      const document = documentFor(text);
      if (
        !document.program ||
        document.diagnostics.some((d) => d.severity === "error")
      )
        return undefined;
      return quotaReferences(text, offset, replacement);
    },
    references(text: string, offset: number) {
      return referencesOsl(
        documentFor(text),
        createTextIndex(text).positionAt(offset),
      );
    },
  };
}
