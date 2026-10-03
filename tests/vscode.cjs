const vscode = require("vscode");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const root = process.env.QSL_REPO;
const checks = [];
const mark = (message) => {
  checks.push(message);
  console.log("PASS: " + message);
};
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(fn, description) {
  for (let i = 0; i < 100; i++) {
    if (await fn()) return;
    await pause(50);
  }
  throw new Error(`Timed out: ${description}`);
}
async function open(name) {
  const document = await vscode.workspace.openTextDocument(
    vscode.Uri.file(path.join(root, "fixtures/vscode", name)),
  );
  const editor = await vscode.window.showTextDocument(document);
  assert.equal(document.languageId, "qsl");
  return editor;
}
exports.run = async function () {
  try {
    const editor = await open("weekend.qsl");
    const extension = vscode.extensions.getExtension("questra.qsl");
    assert(extension);
    await extension.activate();
    assert(extension.isActive);
    for (const suffix of [".hcl", ".qsl.hcl", ".qstra"]) {
      const legacy = await vscode.workspace.openTextDocument(
        vscode.Uri.parse("untitled:unsupported" + suffix),
      );
      assert.notEqual(legacy.languageId, "qsl");
    }
    mark("File association and extension activation");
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
        const qsl = r.items.filter((c) => item.labels.includes(c.label));
        assert.deepEqual(
          qsl.map((c) => c.label),
          item.labels,
        );
        assert.equal(doc.offsetAt(qsl[0].range.start), item.start);
        assert.equal(doc.offsetAt(qsl[0].range.end), item.end);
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
        assert.equal(ds[0].code, item.code);
        assert.equal(doc.getText(ds[0].range), item.spanText);
      }
    }
    mark(
      "Shared editor golden fixture matches native completion, hover and diagnostics",
    );

    const p = editor.document.positionAt(
      editor.document.getText().indexOf("manyOf") + 2,
    );
    const hovers = await vscode.commands.executeCommand(
      "vscode.executeHoverProvider",
      editor.document.uri,
      p,
    );
    assert(
      hovers.some((h) => h.contents.some((c) => c.value?.includes("array"))),
    );
    mark("Registered hover provider describes multiselect answer shape");
    const outline = await vscode.commands.executeCommand(
      "vscode.executeDocumentSymbolProvider",
      editor.document.uri,
    );
    assert(outline.some((s) => s.name === "Q2"));
    mark("Outline contains Q2");
    await vscode.commands.executeCommand("qsl.showProgram");
    const json = vscode.window.activeTextEditor.document;
    assert.equal(json.languageId, "json");
    assert.equal(JSON.parse(json.getText()).profile, "qsl-authoring");
    assert.equal(
      JSON.parse(json.getText()).resources[3].choices.choices[1].value,
      false,
    );
    mark("Compiled-survey command opens JSON with preserved boolean values");
    const bad = await open("diagnostics.qsl");
    await until(
      () => vscode.languages.getDiagnostics(bad.document.uri).length === 3,
      "three diagnostics",
    );
    const errors = vscode.languages.getDiagnostics(bad.document.uri);
    assert(
      errors.some(
        (d) => d.code === "selection-bounds" && d.range.start.line === 3,
      ),
    );
    mark("Published Problems diagnostics include exact min range");
    const good = await fs.readFile(
      path.join(root, "examples/weekend.qsl"),
      "utf8",
    );
    await bad.edit((builder) =>
      builder.replace(
        new vscode.Range(
          bad.document.positionAt(0),
          bad.document.positionAt(bad.document.getText().length),
        ),
        good,
      ),
    );
    await until(
      () => vscode.languages.getDiagnostics(bad.document.uri).length === 0,
      "diagnostics clear after edit",
    );
    mark("Editing invalid document clears stale diagnostics");
    const doc = await vscode.workspace.openTextDocument({
      language: "qsl",
      content: "man",
    });
    const typing = await vscode.window.showTextDocument(doc);
    typing.selection = new vscode.Selection(0, 3, 0, 3);
    const suggestions = await vscode.commands.executeCommand(
      "vscode.executeCompletionItemProvider",
      doc.uri,
      new vscode.Position(0, 3),
    );
    const many = suggestions.items.find((c) => c.label === "manyOf");
    assert(many && many.insertText instanceof vscode.SnippetString);
    assert.equal(many.range.start.character, 0);
    await typing.insertSnippet(many.insertText, many.range);
    assert.match(doc.getText(), /^manyOf "Q2?1?"/);
    await until(
      () => vscode.languages.getDiagnostics(doc.uri).length === 0,
      "completed snippet validates",
    );
    assert(doc.getText().includes("max = 2"));
    mark(
      "Typed man resolves to completion; applying snippet creates a survey block",
    );
    // Make an actual invalid edit and then fix it, ensuring on-change diagnostics run.
    const maxOffset = doc.getText().indexOf("max = 2") + 6;
    await typing.edit((b) =>
      b.replace(
        new vscode.Range(
          doc.positionAt(maxOffset),
          doc.positionAt(maxOffset + 1),
        ),
        "0",
      ),
    );
    await until(
      () =>
        vscode.languages
          .getDiagnostics(doc.uri)
          .some((d) => d.code === "count-type"),
      "typed count error",
    );
    await typing.edit((b) =>
      b.replace(
        new vscode.Range(
          doc.positionAt(maxOffset),
          doc.positionAt(maxOffset + 1),
        ),
        "2",
      ),
    );
    await until(
      () => vscode.languages.getDiagnostics(doc.uri).length === 0,
      "fix typed count",
    );
    mark("Live typing triggers and clears count-type errors");
    await open("syntax-error.qsl");
    await until(
      () =>
        vscode.languages
          .getDiagnostics()
          .some(
            ([uri, ds]) =>
              uri.path.endsWith("syntax-error.qsl") &&
              ds.some((d) => d.code === "hcl-syntax"),
          ),
      "HCL syntax diagnostic",
    );
    mark("WASM HCL parser emits syntax diagnostics in real Extension Host");
    for (const kind of ["maxdiffPick", "conjointPick", "matrix"]) {
      const prefix = kind.slice(0, 3);
      const methodDoc = await vscode.workspace.openTextDocument({
        language: "qsl",
        content: prefix,
      });
      const methodEditor = await vscode.window.showTextDocument(methodDoc);
      const suggestions = await vscode.commands.executeCommand(
        "vscode.executeCompletionItemProvider",
        methodDoc.uri,
        new vscode.Position(0, 3),
      );
      const item = suggestions.items.find((c) => c.label === kind);
      assert(item?.insertText instanceof vscode.SnippetString);
      await methodEditor.insertSnippet(item.insertText, item.range);
      await extension.exports.check(methodDoc);
      assert.equal(vscode.languages.getDiagnostics(methodDoc.uri).length, 0);
      const hover = await vscode.commands.executeCommand(
        "vscode.executeHoverProvider",
        methodDoc.uri,
        new vscode.Position(0, 2),
      );
      assert(
        hover.some((h) =>
          h.contents.some((c) =>
            c.value?.includes(kind === "matrix" ? "row" : "fixed"),
          ),
        ),
      );
      mark(
        `${kind} snippet inserts a valid bounded question and hover describes its scope`,
      );
    }
    const invalidMethods = await fs.readFile(
      path.join(root, "fixtures/method-invalid.qsl"),
      "utf8",
    );
    const methodDoc = await vscode.workspace.openTextDocument({
      language: "qsl",
      content: invalidMethods,
    });
    await vscode.window.showTextDocument(methodDoc);
    await extension.exports.check(methodDoc);
    const methodErrors = vscode.languages.getDiagnostics(methodDoc.uri);
    assert(methodErrors.some((d) => d.code === "duplicate-item"));
    assert(methodErrors.some((d) => d.code === "conjoint-profile-level"));
    mark(
      "Problems reports invalid MaxDiff membership and typed conjoint levels",
    );
    const matrixSource = await fs.readFile(
      path.join(root, "examples/matrix.qsl"),
      "utf8",
    );
    const matrixDoc = await vscode.workspace.openTextDocument({
      language: "qsl",
      content: matrixSource
        .replace('value = "repair"', 'value = "garden"')
        .replace('tags = ["presentation:swipe-cards"]', "tags = [1]"),
    });
    await vscode.window.showTextDocument(matrixDoc);
    await extension.exports.check(matrixDoc);
    const matrixErrors = vscode.languages.getDiagnostics(matrixDoc.uri);
    assert(matrixErrors.some((d) => d.code === "matrix-duplicate"));
    assert(matrixErrors.some((d) => d.code === "tags-type"));
    const tagHover = await vscode.commands.executeCommand(
      "vscode.executeHoverProvider",
      matrixDoc.uri,
      matrixDoc.positionAt(matrixDoc.getText().indexOf("tags =") + 1),
    );
    assert(
      tagHover.some((h) =>
        h.contents.some((c) => c.value?.includes("Teaching-only")),
      ),
    );
    mark(
      "Matrix row diagnostics and teaching-only tag hover run in the real Extension Host",
    );
    const connected = await open("connected.qsl");
    const connectedDoc = connected.document;
    await extension.exports.check(connectedDoc);
    assert.equal(vscode.languages.getDiagnostics(connectedDoc.uri).length, 0);
    const whenOffset = connectedDoc.getText().indexOf("Eligible.value");
    const referenceHover = await vscode.commands.executeCommand(
      "vscode.executeHoverProvider",
      connectedDoc.uri,
      connectedDoc.positionAt(whenOffset + 2),
    );
    assert(
      referenceHover.some((h) =>
        h.contents.some((c) => c.value?.includes("true | false")),
      ),
    );
    const memberSuggestions = await vscode.commands.executeCommand(
      "vscode.executeCompletionItemProvider",
      connectedDoc.uri,
      connectedDoc.positionAt(whenOffset + "Eligible.".length),
    );
    assert(memberSuggestions.items.some((c) => c.label === "value"));
    assert(memberSuggestions.items.some((c) => c.label === "answered"));
    const sourceOffset =
      connectedDoc.getText().indexOf('sourceName = "Activities"') +
      'sourceName = "Act'.length;
    const sourceSuggestions = await vscode.commands.executeCommand(
      "vscode.executeCompletionItemProvider",
      connectedDoc.uri,
      connectedDoc.positionAt(sourceOffset),
    );
    assert(sourceSuggestions.items.some((c) => c.label === "Activities"));
    assert(!sourceSuggestions.items.some((c) => c.label === "Eligible"));
    mark(
      "Connected HCL has prior-answer member/source completion and typed reference hover in the native editor",
    );
    const falseOffset = connectedDoc.getText().indexOf("== false") + 3;
    await connected.edit((b) =>
      b.replace(
        new vscode.Range(
          connectedDoc.positionAt(falseOffset),
          connectedDoc.positionAt(falseOffset + 5),
        ),
        '"false"',
      ),
    );
    await until(
      () =>
        vscode.languages
          .getDiagnostics(connectedDoc.uri)
          .some((d) => d.code === "expression-type"),
      "typed reference error",
    );
    const rangeError = vscode.languages
      .getDiagnostics(connectedDoc.uri)
      .find((d) => d.code === "expression-type");
    assert.equal(
      connectedDoc.getText(rangeError.range),
      'Eligible.value == "false"',
    );
    await connected.edit((b) =>
      b.replace(
        new vscode.Range(
          connectedDoc.positionAt(falseOffset),
          connectedDoc.positionAt(falseOffset + 7),
        ),
        "false",
      ),
    );
    await until(
      () => vscode.languages.getDiagnostics(connectedDoc.uri).length === 0,
      "typed reference error clears",
    );
    mark(
      "Changing boolean false into a string produces an exact expression diagnostic and repairing it clears the error",
    );
    await vscode.commands.executeCommand("qsl.showProgram");
    const definition = JSON.parse(
      vscode.window.activeTextEditor.document.getText(),
    );
    assert.equal(definition.profile, "qsl-authoring");
    assert.equal(
      definition.resources.find((r) => r.name === "Favourite").choices.kind,
      "fromSelections",
    );
    assert.equal(
      definition.resources.find((r) => r.kind === "terminate").code,
      "ineligible",
    );
    assert.deepEqual(definition.bindings.Activities.values, [
      "walking",
      "cycling",
      "reading",
    ]);
    mark(
      "Compiled connected definition preserves authoring declarations and inferred domains without pretending to execute them",
    );
    const recording = await open("recording.qsl");
    const recordingDoc = recording.document;
    await extension.exports.check(recordingDoc);
    assert.equal(vscode.languages.getDiagnostics(recordingDoc.uri).length, 0);
    const slot = recordingDoc.getText().indexOf("Q1.selected.label");
    const slots = await vscode.commands.executeCommand(
      "vscode.executeCompletionItemProvider",
      recordingDoc.uri,
      recordingDoc.positionAt(slot + 3),
    );
    assert(slots.items.some((c) => c.label === "selected"));
    assert(slots.items.some((c) => c.label === "value"));
    const labelItems = await vscode.commands.executeCommand(
      "vscode.executeCompletionItemProvider",
      recordingDoc.uri,
      recordingDoc.positionAt(slot + "Q1.selected.".length),
    );
    assert(labelItems.items.some((c) => c.label === "label"));
    const pipeHover = await vscode.commands.executeCommand(
      "vscode.executeHoverProvider",
      recordingDoc.uri,
      recordingDoc.positionAt(slot + 3),
    );
    assert(
      pipeHover.some((h) =>
        h.contents.some((c) => c.value?.includes("string")),
      ),
    );
    mark(
      "Recording HCL passes startup-equivalent validation and provides real prompt-slot member completion and hover",
    );
    await recording.edit((b) =>
      b.replace(
        new vscode.Range(
          recordingDoc.positionAt(slot),
          recordingDoc.positionAt(slot + "Q1.selected.label".length),
        ),
        "Q1.missing",
      ),
    );
    await until(
      () =>
        vscode.languages
          .getDiagnostics(recordingDoc.uri)
          .some((d) => d.code === "content-expression"),
      "content reference diagnostic",
    );
    await recording.edit((b) =>
      b.replace(
        new vscode.Range(
          recordingDoc.positionAt(slot),
          recordingDoc.positionAt(slot + "Q1.missing".length),
        ),
        "Q1.selected.label",
      ),
    );
    await until(
      () => vscode.languages.getDiagnostics(recordingDoc.uri).length === 0,
      "content repair clears",
    );
    mark(
      "Invalid piped member publishes a diagnostic and repair clears it in the real Extension Host",
    );
    await vscode.commands.executeCommand("qsl.showProgram");
    const recordingReport = JSON.parse(
      vscode.window.activeTextEditor.document.getText(),
    );
    assert.equal(
      recordingReport.resources.find((r) => r.name === "Q2").prompt,
      "You answered ${Q1.selected.label}. Which activities have you tried?",
    );
    assert.equal(
      recordingReport.resources
        .find((r) => r.name === "Q2")
        .choices.choices.at(-1).terminate.code,
      "inactive",
    );
    assert.deepEqual(recordingReport.execution.dependencies.Q2, ["Q1"]);
    assert(recordingReport.execution.validation.statesChecked > 0);
    mark(
      "Compiled report preserves canonical per-choice termination and piping with the validated dependency graph",
    );
    console.log(`QSL VS CODE: ${checks.length} integration checks passed`);
    await fs.writeFile(
      path.join(root, "artifacts/vscode-verification.json"),
      JSON.stringify(
        {
          passed: true,
          vscode: vscode.version,
          platform: process.platform,
          date: new Date().toISOString(),
          extensionPath: extension.extensionPath,
          checks,
        },
        null,
        2,
      ),
    );
  } catch (error) {
    await fs.writeFile(
      path.join(root, "artifacts/vscode-verification.json"),
      JSON.stringify(
        { passed: false, checks, error: String(error), stack: error.stack },
        null,
        2,
      ),
    );
    throw error;
  }
};
