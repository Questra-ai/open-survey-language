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
  type OslDocument = import("./language-service.ts").OslDocument;
  // Keep synchronous provider APIs; use exact-source semantic analysis when available.
  const recent = new Map<string, OslDocument>();
  // The latest analysis of each document a host has open. `recent` alone would
  // lose one document's analysis while others are checked.
  const open = new Map<
    string,
    { check: number; text?: string; analysis?: OslDocument }
  >();
  let checks = 0;
  const documentFor = (text: string) => {
    const known = recent.get(text);
    if (known) return known;
    for (const entry of open.values())
      if (entry.analysis && entry.text === text) return entry.analysis;
    return scanOslDocument(text);
  };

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
        /**
         * A host's id for the open document this text comes from, such as its
         * URI. Its latest analysis is kept for completion, hover, navigation
         * and rename until `close` is called with the same id.
         */
        document?: string;
      } = {},
    ) {
      const check = ++checks;
      const { document: id, ...parseOptions } = options;
      if (id !== undefined && !open.has(id)) open.set(id, { check: 0 });
      const entry = id === undefined ? undefined : open.get(id);
      const document = await parseOslDocument(text, {}, parser, parseOptions);
      recent.delete(text);
      recent.set(text, document);
      if (recent.size > 8) recent.delete(recent.keys().next().value!);
      // A slower check of older text must not replace a newer one, and a check
      // that ends after `close` updates an entry no longer in `open`.
      if (entry && check > entry.check)
        Object.assign(entry, { check, text, analysis: document });
      return {
        program: document.program,
        diagnostics: document.diagnostics.map((d) => ({
          ...d,
          ...offsets(text, d.range),
        })),
      };
    },
    /** Releases what `diagnostics` kept for a document the host has closed. */
    close(document: string) {
      open.delete(document);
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
