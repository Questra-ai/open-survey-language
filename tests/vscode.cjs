const vscode = require("vscode");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const root = process.env.QSL_REPO,
  checks = [];
const mark = (s) => {
  checks.push(s);
  console.log("PASS: " + s);
};
exports.run = async () => {
  try {
    const extension = vscode.extensions.getExtension("questra.qsl");
    assert(extension);
    await extension.activate();
    const source = await fs.readFile(
      path.join(root, "examples/cross.qsl"),
      "utf8",
    );
    const document = await vscode.workspace.openTextDocument(
      vscode.Uri.file(path.join(root, "examples/cross.qsl")),
    );
    assert.equal(document.languageId, "qsl");
    const editor = await vscode.window.showTextDocument(document);
    await extension.exports.check(document);
    assert.equal(
      vscode.languages
        .getDiagnostics(document.uri)
        .filter((d) => d.severity === vscode.DiagnosticSeverity.Error).length,
      0,
    );
    mark("Real .qsl file activates full-language verification");
    for (const suffix of [".hcl", ".qsl.hcl", ".qstra"])
      assert.notEqual(
        (
          await vscode.workspace.openTextDocument(
            vscode.Uri.parse("untitled:legacy" + suffix),
          )
        ).languageId,
        "qsl",
      );
    mark("Only .qsl associates with QSL");
    const golden = JSON.parse(
      await fs.readFile(path.join(root, "fixtures/editor-golden.json"), "utf8"),
    );
    for (const [kind, item] of Object.entries(golden)) {
      const doc = await vscode.workspace.openTextDocument({
        language: "qsl",
        content: item.source,
      });
      if (kind === "completion") {
        const r = await vscode.commands.executeCommand(
          "vscode.executeCompletionItemProvider",
          doc.uri,
          doc.positionAt(item.offset),
        );
        const c = r.items.find((c) => c.label === "cross");
        assert(c);
        assert.equal(doc.offsetAt(c.range.start), item.start);
        assert.equal(doc.offsetAt(c.range.end), item.end);
      } else if (kind === "hover") {
        const r = await vscode.commands.executeCommand(
          "vscode.executeHoverProvider",
          doc.uri,
          doc.positionAt(item.offset),
        );
        assert(
          r.some((h) =>
            h.contents.some((c) => c.value?.includes(item.contains)),
          ),
        );
      } else {
        await extension.exports.check(doc);
        const ds = vscode.languages.getDiagnostics(doc.uri);
        assert(
          ds.some(
            (d) =>
              d.code === item.code &&
              doc.getText(d.range).includes(item.spanText),
          ),
        );
      }
    }
    mark(
      "Shared cross completion/hover/diagnostic golden matches native providers",
    );
    const all = await vscode.workspace.openTextDocument({
      language: "qsl",
      content: "",
    });
    const suggestions = await vscode.commands.executeCommand(
      "vscode.executeCompletionItemProvider",
      all.uri,
      new vscode.Position(0, 0),
    );
    for (const kind of [
      "cross",
      "sample",
      "function",
      "group",
      "table",
      "videoResponse",
      "textHighlight",
      "cardSort",
    ])
      assert(suggestions.items.some((c) => c.label === kind));
    mark("Complete resource vocabulary exposed in native completion");
    await vscode.window.showTextDocument(document);
    await editor.edit((b) =>
      b.replace(
        new vscode.Range(
          document.positionAt(0),
          document.positionAt(document.getText().length),
        ),
        source.replace("versions = 10", "versions = 0"),
      ),
    );
    await extension.exports.check(document);
    assert(
      vscode.languages
        .getDiagnostics(document.uri)
        .some((d) => d.code === "schema"),
    );
    mark("Actual cross schema edit publishes an error");
    await editor.edit((b) =>
      b.replace(
        new vscode.Range(
          document.positionAt(0),
          document.positionAt(document.getText().length),
        ),
        source,
      ),
    );
    await extension.exports.check(document);
    assert.equal(vscode.languages.getDiagnostics(document.uri).length, 0);
    mark("Cross repair clears diagnostics");
    for (const file of await fs.readdir(path.join(root, "examples"))) {
      if (!file.endsWith(".qsl")) continue;
      const doc = await vscode.workspace.openTextDocument({
        language: "qsl",
        content: await fs.readFile(path.join(root, "examples", file), "utf8"),
      });
      await extension.exports.check(doc);
      assert.equal(
        vscode.languages
          .getDiagnostics(doc.uri)
          .filter((d) => d.severity === vscode.DiagnosticSeverity.Error).length,
        0,
        file,
      );
    }
    mark("All synthetic full-language examples verify in the extension host");
    await vscode.window.showTextDocument(document);
    await vscode.commands.executeCommand("qsl.showProgram");
    const program = JSON.parse(
      vscode.window.activeTextEditor.document.getText(),
    );
    assert(program.some((r) => r.kind === "cross" && r.conceptsPerTask === 2));
    assert(program.some((r) => r.kind === "forEach"));
    mark("Verified-definition command preserves actual cross and loop IR");
    const result = {
      passed: true,
      vscode: vscode.version,
      extensionPath: extension.extensionPath,
      checks,
    };
    await fs.writeFile(
      path.join(root, "artifacts/vscode-verification.json"),
      JSON.stringify(result, null, 2),
    );
  } catch (error) {
    await fs.writeFile(
      path.join(root, "artifacts/vscode-verification.json"),
      JSON.stringify({ passed: false, checks, error: String(error) }, null, 2),
    );
    throw error;
  }
};
