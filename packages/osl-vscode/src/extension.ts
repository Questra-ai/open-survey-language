import * as vscode from "vscode";
import { createLanguageService } from "@questra-ai/osl-language-service";
import { parse } from "@cdktf/hcl2json";
const {
  completions,
  hover,
  symbols,
  diagnostics,
  definition,
  references,
  quotaRename,
  close,
} = createLanguageService(parse);
import type { Span } from "@questra-ai/osl-core/portable";

export function activate(context: vscode.ExtensionContext) {
  const collection = vscode.languages.createDiagnosticCollection("OSL");
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  let disposed = false;
  const range = (document: vscode.TextDocument, span: Span) =>
    new vscode.Range(
      document.positionAt(span.start),
      document.positionAt(span.end),
    );
  const check = async (document: vscode.TextDocument) => {
    if (document.languageId !== "osl" || document.isClosed) return;
    const version = document.version;
    try {
      const result = await diagnostics(document.getText(), {
        document: document.uri.toString(),
      });
      if (disposed || document.isClosed || document.version !== version) return;
      collection.set(
        document.uri,
        result.diagnostics.map((d) => {
          const diagnostic = new vscode.Diagnostic(
            range(document, d),
            d.message,
            d.severity === "error"
              ? vscode.DiagnosticSeverity.Error
              : vscode.DiagnosticSeverity.Warning,
          );
          diagnostic.code = d.code;
          diagnostic.source = "OSL";
          return diagnostic;
        }),
      );
    } catch (error) {
      if (!disposed && !document.isClosed && document.version === version)
        collection.set(document.uri, [
          new vscode.Diagnostic(
            new vscode.Range(0, 0, 0, 1),
            `OSL parser unavailable: ${String(error)}`,
          ),
        ]);
    }
  };
  const schedule = (document: vscode.TextDocument) => {
    if (document.languageId !== "osl") return;
    const key = document.uri.toString();
    clearTimeout(timers.get(key));
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        void check(document);
      }, 120),
    );
  };
  context.subscriptions.push(
    collection,
    {
      dispose() {
        disposed = true;
        timers.forEach(clearTimeout);
        timers.clear();
      },
    },
    vscode.workspace.onDidOpenTextDocument(schedule),
    vscode.workspace.onDidChangeTextDocument((e) => schedule(e.document)),
    vscode.workspace.onDidCloseTextDocument((d) => {
      const key = d.uri.toString();
      clearTimeout(timers.get(key));
      timers.delete(key);
      close(key);
      collection.delete(d.uri);
    }),
    vscode.languages.registerCompletionItemProvider(
      { language: "osl" },
      {
        provideCompletionItems(document, position) {
          return completions(
            document.getText(),
            document.offsetAt(position),
          ).map((c) => {
            const item = new vscode.CompletionItem(
              c.label,
              vscode.CompletionItemKind.Snippet,
            );
            item.insertText = new vscode.SnippetString(c.insertText);
            item.range = range(document, c);
            item.detail = c.detail;
            item.documentation = c.detail;
            return item;
          });
        },
      },
      ".",
    ),
    vscode.languages.registerHoverProvider(
      { language: "osl" },
      {
        provideHover(document, position) {
          const h = hover(document.getText(), document.offsetAt(position));
          return h
            ? new vscode.Hover(
                new vscode.MarkdownString(h.markdown),
                range(document, h),
              )
            : undefined;
        },
      },
    ),
    vscode.languages.registerDefinitionProvider(
      { language: "osl" },
      {
        provideDefinition(document, position) {
          const location = definition(
            document.getText(),
            document.offsetAt(position),
          );
          return location
            ? new vscode.Location(
                document.uri,
                new vscode.Range(
                  location.range.start.line,
                  location.range.start.character,
                  location.range.end.line,
                  location.range.end.character,
                ),
              )
            : undefined;
        },
      },
    ),
    vscode.languages.registerRenameProvider(
      { language: "osl" },
      {
        prepareRename(document, position) {
          const target = quotaRename(
            document.getText(),
            document.offsetAt(position),
          );
          if (!target) return undefined;
          return range(document, target.origin);
        },
        provideRenameEdits(document, position, name) {
          const target = quotaRename(
            document.getText(),
            document.offsetAt(position),
            name,
          );
          if (!target) return undefined;
          const edits = new vscode.WorkspaceEdit();
          for (const span of target.spans)
            edits.replace(document.uri, range(document, span), name);
          return edits;
        },
      },
    ),
    vscode.languages.registerReferenceProvider(
      { language: "osl" },
      {
        provideReferences(document, position) {
          return references(
            document.getText(),
            document.offsetAt(position),
          ).map(
            (location) =>
              new vscode.Location(
                document.uri,
                new vscode.Range(
                  location.range.start.line,
                  location.range.start.character,
                  location.range.end.line,
                  location.range.end.character,
                ),
              ),
          );
        },
      },
    ),
    vscode.languages.registerDocumentSymbolProvider(
      { language: "osl" },
      {
        provideDocumentSymbols(document) {
          return symbols(document.getText()).map(
            (s) =>
              new vscode.DocumentSymbol(
                s.name,
                s.detail,
                vscode.SymbolKind.Struct,
                range(document, s),
                range(document, s.selection),
              ),
          );
        },
      },
    ),
    vscode.commands.registerCommand("osl.showProgram", async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document.languageId !== "osl")
        return vscode.window.showInformationMessage("Open a OSL survey first.");
      const result = await diagnostics(editor.document.getText());
      if (
        !result.program ||
        result.diagnostics.some((d) => d.severity === "error")
      )
        return vscode.window.showErrorMessage(
          "Fix the OSL diagnostics before compiling.",
        );
      await vscode.window.showTextDocument(
        await vscode.workspace.openTextDocument({
          language: "json",
          content: JSON.stringify(result.program, null, 2),
        }),
        vscode.ViewColumn.Beside,
      );
    }),
  );
  vscode.workspace.textDocuments.forEach(schedule);
  return { check };
}
