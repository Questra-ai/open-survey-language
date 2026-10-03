import * as vscode from "vscode";
import { createLanguageService } from "@qsl/language-service";
import { parse } from "@cdktf/hcl2json";
const { completions, hover, symbols, diagnostics } =
  createLanguageService(parse);
import type { Span } from "@qsl/core/portable";

export function activate(context: vscode.ExtensionContext) {
  const collection = vscode.languages.createDiagnosticCollection("QSL");
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  let disposed = false;
  const range = (document: vscode.TextDocument, span: Span) =>
    new vscode.Range(
      document.positionAt(span.start),
      document.positionAt(span.end),
    );
  const check = async (document: vscode.TextDocument) => {
    if (document.languageId !== "qsl") return;
    const version = document.version;
    try {
      const result = await diagnostics(document.getText());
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
          diagnostic.source = "QSL";
          return diagnostic;
        }),
      );
    } catch (error) {
      if (!disposed && !document.isClosed && document.version === version)
        collection.set(document.uri, [
          new vscode.Diagnostic(
            new vscode.Range(0, 0, 0, 1),
            `QSL parser unavailable: ${String(error)}`,
          ),
        ]);
    }
  };
  const schedule = (document: vscode.TextDocument) => {
    if (document.languageId !== "qsl") return;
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
      collection.delete(d.uri);
    }),
    vscode.languages.registerCompletionItemProvider(
      { language: "qsl" },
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
            item.documentation = c.detail;
            return item;
          });
        },
      },
      ".",
    ),
    vscode.languages.registerHoverProvider(
      { language: "qsl" },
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
    vscode.languages.registerDocumentSymbolProvider(
      { language: "qsl" },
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
    vscode.commands.registerCommand("qsl.showProgram", async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document.languageId !== "qsl")
        return vscode.window.showInformationMessage("Open a QSL survey first.");
      const result = await diagnostics(editor.document.getText());
      if (!result.definition || !result.executable)
        return vscode.window.showErrorMessage(
          "Fix the QSL diagnostics before compiling.",
        );
      await vscode.window.showTextDocument(
        await vscode.workspace.openTextDocument({
          language: "json",
          content: JSON.stringify(
            {
              ...result.definition,
              execution: {
                profile: result.executable.profile,
                dependencies: result.executable.dependencies,
                validation: result.executable.validation,
              },
            },
            null,
            2,
          ),
        }),
        vscode.ViewColumn.Beside,
      );
    }),
  );
  vscode.workspace.textDocuments.forEach(schedule);
  return { check };
}
