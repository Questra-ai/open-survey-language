const vscode = require("vscode");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const root = process.env.OSL_REPO,
  checks = [];
const mark = (s) => {
  checks.push(s);
  console.log("PASS: " + s);
};
exports.run = async () => {
  try {
    const extension = vscode.extensions.getExtension("questra.osl");
    assert(extension);
    await extension.activate();
    const source = await fs.readFile(
      path.join(root, "examples/research.osl"),
      "utf8",
    );
    const document = await vscode.workspace.openTextDocument(
      vscode.Uri.file(path.join(root, "examples/research.osl")),
    );
    assert.equal(document.languageId, "osl");
    const editor = await vscode.window.showTextDocument(document);
    await extension.exports.check(document);
    assert.equal(
      vscode.languages
        .getDiagnostics(document.uri)
        .filter((d) => d.severity === vscode.DiagnosticSeverity.Error).length,
      0,
    );
    mark("Real .osl file activates full-language verification");
    for (const suffix of [".hcl", ".osl.hcl", ".txt", ".json"])
      assert.notEqual(
        (
          await vscode.workspace.openTextDocument(
            vscode.Uri.parse("untitled:other" + suffix),
          )
        ).languageId,
        "osl",
      );
    mark("Only .osl associates with OSL");
    const golden = JSON.parse(
      await fs.readFile(path.join(root, "fixtures/editor-golden.json"), "utf8"),
    );
    for (const [kind, item] of Object.entries(golden)) {
      const doc = await vscode.workspace.openTextDocument({
        language: "osl",
        content: item.source,
      });
      if (kind === "completion") {
        const r = await vscode.commands.executeCommand(
          "vscode.executeCompletionItemProvider",
          doc.uri,
          doc.positionAt(item.offset),
        );
        const c = r.items.find((c) => c.label === item.labels[0]);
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
      "Shared research completion/hover/diagnostic golden matches native providers",
    );
    const dynamic = JSON.parse(
      await fs.readFile(
        path.join(root, "fixtures/dynamic-golden.json"),
        "utf8",
      ),
    );
    const dynamicDoc = await vscode.workspace.openTextDocument({
      language: "osl",
      content: dynamic.source,
    });
    await extension.exports.check(dynamicDoc);
    assert.equal(
      vscode.languages
        .getDiagnostics(dynamicDoc.uri)
        .filter((d) => d.severity === vscode.DiagnosticSeverity.Error).length,
      0,
    );
    const dynamicCompletion = await vscode.commands.executeCommand(
      "vscode.executeCompletionItemProvider",
      dynamicDoc.uri,
      dynamicDoc.positionAt(dynamic.memberOffset),
    );
    assert(
      dynamicCompletion.items.some(
        (item) =>
          item.label === "value" && item.detail.includes(dynamic.expectedType),
      ),
    );
    const dynamicHover = await vscode.commands.executeCommand(
      "vscode.executeHoverProvider",
      dynamicDoc.uri,
      dynamicDoc.positionAt(dynamic.hoverOffset),
    );
    assert(
      dynamicHover.some((h) =>
        h.contents.some((content) =>
          (content.value ?? String(content)).includes(dynamic.expectedType),
        ),
      ),
    );
    const dynamicBad = await vscode.workspace.openTextDocument({
      language: "osl",
      content: dynamic.invalid,
    });
    await extension.exports.check(dynamicBad);
    assert(
      vscode.languages
        .getDiagnostics(dynamicBad.uri)
        .some(
          (d) =>
            d.message.includes("expression produces") &&
            dynamicBad.getText(d.range).trim() === dynamic.invalidSpan,
        ),
    );
    mark(
      "Resource-derived output types and precise dynamic mismatch diagnostics",
    );
    for (const file of (
      await fs.readdir(path.join(root, "fixtures/resource-output-goldens"))
    ).filter((file) => file.endsWith(".json"))) {
      const g = JSON.parse(
        await fs.readFile(
          path.join(root, "fixtures/resource-output-goldens", file),
          "utf8",
        ),
      );
      const d = await vscode.workspace.openTextDocument({
        language: "osl",
        content: g.source,
      });
      await extension.exports.check(d);
      assert(
        !vscode.languages
          .getDiagnostics(d.uri)
          .some((x) => x.severity === vscode.DiagnosticSeverity.Error),
      );
      const c = await vscode.commands.executeCommand(
        "vscode.executeCompletionItemProvider",
        d.uri,
        d.positionAt(g.memberOffset),
      );
      assert(
        c.items.some(
          (x) => x.label === g.member && x.detail.includes(g.expectedType),
        ),
      );
      for (const forbidden of g.forbidden ?? [])
        assert(!c.items.some((x) => x.label === forbidden));
      const h = await vscode.commands.executeCommand(
        "vscode.executeHoverProvider",
        d.uri,
        d.positionAt(g.hoverOffset),
      );
      assert(
        h.some((x) =>
          x.contents.some((v) =>
            (v.value ?? String(v)).includes(g.expectedType),
          ),
        ),
      );
      const defs = await vscode.commands.executeCommand(
        "vscode.executeDefinitionProvider",
        d.uri,
        d.positionAt(g.referenceOffset),
      );
      assert(defs.length);
      const bad = await vscode.workspace.openTextDocument({
        language: "osl",
        content: g.invalid,
      });
      await extension.exports.check(bad);
      assert(
        vscode.languages
          .getDiagnostics(bad.uri)
          .some((x) => x.message.includes(g.errorText)),
      );
      mark(
        `${g.member}: typed completion, hover, definition and invalid member diagnostics`,
      );
    }
    const revisited = await vscode.commands.executeCommand(
      "vscode.executeCompletionItemProvider",
      dynamicDoc.uri,
      dynamicDoc.positionAt(dynamic.memberOffset),
    );
    assert(
      revisited.items.some(
        (item) =>
          item.label === "value" && item.detail.includes(dynamic.expectedType),
      ),
      "a document left open keeps typed completion",
    );
    mark("An open document keeps typed completion while others are checked");
    const planned = await fs.readFile(
      path.join(root, "fixtures/quota-targets.osl"),
      "utf8",
    );
    const quotas = await vscode.workspace.openTextDocument({
      language: "osl",
      content: planned,
    });
    await extension.exports.check(quotas);
    const renamed = await vscode.commands.executeCommand(
      "vscode.executeDocumentRenameProvider",
      quotas.uri,
      quotas.positionAt(planned.indexOf("combined.limit")),
      "totalWeekly",
    );
    const edits = renamed.get(quotas.uri);
    assert.deepEqual(
      edits.map((e) => quotas.getText(e.range)),
      ["combined", "combined"],
    );
    assert(edits.every((e) => e.newText === "totalWeekly"));
    mark("Renaming a quota cell updates its native target reference");
    const all = await vscode.workspace.openTextDocument({
      language: "osl",
      content: "",
    });
    const suggestions = await vscode.commands.executeCommand(
      "vscode.executeCompletionItemProvider",
      all.uri,
      new vscode.Position(0, 0),
    );
    const { RESOURCE_KINDS } = await import(
      require("node:url").pathToFileURL(path.join(root, "dist/core.js")).href
    );
    assert(RESOURCE_KINDS.length > 0);
    for (const { kind } of RESOURCE_KINDS)
      assert(
        suggestions.items.some((c) => c.label === kind),
        kind,
      );
    mark("Complete resource vocabulary exposed in native completion");
    await vscode.window.showTextDocument(document);
    await editor.edit((b) =>
      b.replace(
        new vscode.Range(
          document.positionAt(0),
          document.positionAt(document.getText().length),
        ),
        source.replace('color = "#39B54A"', 'color = "green"'),
      ),
    );
    await extension.exports.check(document);
    assert(
      vscode.languages
        .getDiagnostics(document.uri)
        .some((d) => d.code === "schema"),
    );
    mark("Actual research schema edit publishes an error");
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
    mark("Research repair clears diagnostics");
    for (const file of await fs.readdir(path.join(root, "examples"))) {
      if (!file.endsWith(".osl")) continue;
      const doc = await vscode.workspace.openTextDocument({
        language: "osl",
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
    await vscode.commands.executeCommand("osl.showProgram");
    const program = JSON.parse(
      vscode.window.activeTextEditor.document.getText(),
    );
    assert(
      program.some(
        (r) => r.kind === "pick" && r.from === "featureDesign.versions",
      ),
    );
    assert(program.some((r) => r.kind === "forEach"));
    mark("Verified-definition command preserves actual pick and loop IR");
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
