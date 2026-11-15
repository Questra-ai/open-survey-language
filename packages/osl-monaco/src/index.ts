import type * as Monaco from "monaco-editor";
import {
  createLanguageService,
  OSL_RESOURCE_KINDS,
} from "@questra-ai/osl-language-service";
import type { HclParser, Span } from "@questra-ai/osl-core/portable";
/** Register once per Monaco instance. The caller owns models and parser loading. */
export function registerOsl(monaco: typeof Monaco, parser: HclParser) {
  const service = createLanguageService(parser);
  const disposables: Monaco.IDisposable[] = [];
  const models = new Map<Monaco.editor.ITextModel, Monaco.IDisposable[]>();
  let disposed = false;
  monaco.languages.register({
    id: "osl",
    aliases: ["Open Survey Language", "OSL", "osl"],
    extensions: [".osl"],
  });
  const range = (model: Monaco.editor.ITextModel, span: Span) => {
    const a = model.getPositionAt(span.start),
      b = model.getPositionAt(span.end);
    return {
      startLineNumber: a.lineNumber,
      startColumn: a.column,
      endLineNumber: b.lineNumber,
      endColumn: b.column,
    };
  };
  async function check(model: Monaco.editor.ITextModel) {
    if (disposed || model.isDisposed() || model.getLanguageId() !== "osl")
      return;
    const version = model.getVersionId();
    const result = await service.diagnostics(model.getValue());
    if (
      disposed ||
      model.isDisposed() ||
      model.getVersionId() !== version ||
      model.getLanguageId() !== "osl"
    )
      return;
    monaco.editor.setModelMarkers(
      model,
      "osl",
      result.diagnostics.map((d) => ({
        ...range(model, d),
        message: d.message,
        code: d.code,
        severity:
          d.severity === "error"
            ? monaco.MarkerSeverity.Error
            : monaco.MarkerSeverity.Warning,
        source: "OSL",
      })),
    );
  }
  function attach(model: Monaco.editor.ITextModel) {
    if (models.has(model)) return;
    models.set(model, [
      model.onDidChangeContent(() => {
        void check(model);
      }),
      model.onWillDispose(() => {
        models.get(model)?.forEach((d) => d.dispose());
        models.delete(model);
      }),
    ]);
    void check(model);
  }
  disposables.push(
    monaco.languages.registerCompletionItemProvider("osl", {
      triggerCharacters: ["."],
      provideCompletionItems(model, position) {
        return {
          suggestions: service
            .completions(model.getValue(), model.getOffsetAt(position))
            .map((c) => ({
              label: c.label,
              detail: c.detail,
              insertText: c.insertText,
              kind: monaco.languages.CompletionItemKind.Snippet,
              insertTextRules:
                monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
              range: range(model, c),
            })),
        };
      },
    }),
  );
  disposables.push(
    monaco.languages.registerHoverProvider("osl", {
      provideHover(model, position) {
        const h = service.hover(model.getValue(), model.getOffsetAt(position));
        return h
          ? { range: range(model, h), contents: [{ value: h.markdown }] }
          : null;
      },
    }),
  );
  const nativeRange = (r: import("@questra-ai/osl-core/contracts").Range) => ({
    startLineNumber: r.start.line + 1,
    startColumn: r.start.character + 1,
    endLineNumber: r.end.line + 1,
    endColumn: r.end.character + 1,
  });
  disposables.push(
    monaco.languages.setMonarchTokensProvider("osl", {
      keywords: OSL_RESOURCE_KINDS,
      tokenizer: {
        root: [
          [
            /[a-zA-Z_]\w*/,
            { cases: { "@keywords": "keyword", "@default": "identifier" } },
          ],
          [/"(?:[^"\\]|\\.)*"/, "string"],
          [/#.*$|\/\/.*$/, "comment"],
          [/\d+(?:\.\d+)?/, "number"],
        ],
      },
    }),
  );
  disposables.push(
    monaco.languages.registerDefinitionProvider("osl", {
      provideDefinition(model, position) {
        const l = service.definition(
          model.getValue(),
          model.getOffsetAt(position),
        );
        return l ? { uri: model.uri, range: nativeRange(l.range) } : null;
      },
    }),
  );
  disposables.push(
    monaco.languages.registerReferenceProvider("osl", {
      provideReferences(model, position) {
        return service
          .references(model.getValue(), model.getOffsetAt(position))
          .map((l) => ({ uri: model.uri, range: nativeRange(l.range) }));
      },
    }),
  );
  disposables.push(
    monaco.editor.onDidCreateModel(attach),
    monaco.editor.onDidChangeModelLanguage((e) => {
      monaco.editor.setModelMarkers(e.model, "osl", []);
      void check(e.model);
    }),
  );
  monaco.editor.getModels().forEach(attach);
  return {
    service,
    check,
    dispose() {
      disposed = true;
      disposables.forEach((d) => d.dispose());
      for (const [model, ds] of models) {
        ds.forEach((d) => d.dispose());
        if (!model.isDisposed())
          monaco.editor.setModelMarkers(model, "osl", []);
      }
      models.clear();
    },
  };
}
