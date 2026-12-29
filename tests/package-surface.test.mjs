import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

// The root manifest is what a pinned git dependency resolves. Self-reference
// exercises exactly the `exports` map and built files a consumer receives.
const manifest = JSON.parse(await readFile("package.json", "utf8"));

test("root exports resolve to built bundles with declarations", async () => {
  assert.equal(manifest.private, undefined);
  assert.equal(manifest.publishConfig.access, "public");
  assert.equal(manifest.license, "Apache-2.0");
  assert.deepEqual(Object.keys(manifest.exports), [
    "./core",
    "./language-service",
    "./monaco",
    "./browser-parser",
    "./browser-parser/parser.wasm.gz",
    "./package.json",
  ]);
  const core = await import("@questra-ai/osl/core");
  const service = await import("@questra-ai/osl/language-service");
  const source = await readFile("examples/research.osl", "utf8");
  const compiled = await core.compileHcl(source);
  assert.equal(compiled.error, undefined);
  const program = core.ProgramSchema.parse(compiled.program);
  assert.equal(core.verifyProgram(program).lowCount, 0);
  const again = await core.compileHcl(core.serializeProgramToHcl(program));
  assert.deepEqual(core.ProgramSchema.parse(again.program), program);
  const invalid = await readFile("fixtures/invalid-research.osl", "utf8");
  const { diagnostics } = await service
    .createLanguageService(core.parseHcl)
    .diagnostics(invalid);
  assert(diagnostics.some((d) => d.severity === "error"));
  for (const d of diagnostics) {
    assert.equal(typeof d.range.start.line, "number");
    assert.equal(typeof d.start, "number");
  }
});

test("root core export carries annotations and the translation APIs", async () => {
  const core = await import("@questra-ai/osl/core");
  const annotated = core.ProgramSchema.parse(
    (await core.compileHcl(await readFile("examples/annotations.osl", "utf8")))
      .program,
  );
  assert.deepEqual(annotated[1].annotations, { "acme/layout": "split" });
  const program = core.ProgramSchema.parse(
    (await core.compileHcl(await readFile("examples/translations.osl", "utf8")))
      .program,
  );
  const { file, errors } = core.parseTranslationFile(
    await readFile("examples/translations.de.translations.json", "utf8"),
    "de",
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(core.translationReport(program).targetLocales, []);
  const index = core.createTranslationIndex(program, [file]);
  assert.equal(index.report().complete, true);
  assert.equal(
    index.resolve("frequency", "choices.weekly.label", "de").text,
    "Jede Woche",
  );
  assert.equal(index.localize("de")[0].name, "Aktivitäten vor Ort");
  assert.equal(
    core.verifyProgram(program, { translations: [file] }).triage.length,
    0,
  );
});

test("root core export lists the files a definition refers to", async () => {
  const core = await import("@questra-ai/osl/core");
  const program = core.ProgramSchema.parse(
    (
      await core.compileHcl(
        await readFile("examples/all-resources.osl", "utf8"),
      )
    ).program,
  );
  const { files, findings } = core.referencedFiles(program);
  assert.deepEqual(findings, []);
  assert.deepEqual(
    files.map((file) => file.name),
    ["pastry-shelf.png", "logo.png"],
  );
  assert.deepEqual(core.contentMarkupIssues("<u>fine</u>"), []);
  assert.equal(core.contentMarkupIssues("<p>no</p>").length, 1);
  assert.equal(core.fileNameIssue("a/b.png"), undefined);
  assert.equal(core.fileNameIssue("a//b.png") !== undefined, true);
  assert.deepEqual(core.fileNameSegments("a/b.png"), ["a", "b.png"]);
});

test("root browser parser export parses with the shipped WebAssembly", async () => {
  assert.deepEqual(manifest.peerDependencies, { "monaco-editor": "^0.52.2" });
  assert.equal(manifest.peerDependenciesMeta["monaco-editor"].optional, true);
  // The entry loads the Go runtime shim itself; the gzip-compressed parser is
  // the file a bundler serves for `…/browser-parser/parser.wasm.gz`.
  const { createBrowserParser } =
    await import("@questra-ai/osl/browser-parser");
  const wasm = await readFile(
    fileURLToPath(
      import.meta.resolve("@questra-ai/osl/browser-parser/parser.wasm.gz"),
    ),
  );
  assert.deepEqual([...wasm.subarray(0, 2)], [0x1f, 0x8b]);
  const parser = await createBrowserParser(wasm);
  const core = await import("@questra-ai/osl/core");
  const source = await readFile("examples/research.osl", "utf8");
  assert.deepEqual(
    await parser("survey.osl", source),
    await core.parseHcl("survey.osl", source),
  );
  await assert.rejects(parser("survey.osl", 'radio "q" {'));
  const { diagnostics } = await (
    await import("@questra-ai/osl/language-service")
  )
    .createLanguageService(parser)
    .diagnostics(await readFile("fixtures/invalid-research.osl", "utf8"));
  assert(diagnostics.some((d) => d.severity === "error"));
});

test("root monaco export registers the language on a Monaco instance", async () => {
  const text = await readFile("dist/monaco.js", "utf8");
  // One language service for the page: the adapter imports the sibling bundle
  // and never Monaco itself (the host application supplies it).
  assert.match(text, /from "\.\/language-service\.js"/);
  assert.doesNotMatch(text, /from "monaco-editor/);
  const { registerOsl, OSL_LANGUAGE_ID } =
    await import("@questra-ai/osl/monaco");
  const core = await import("@questra-ai/osl/core");
  const calls = [];
  const disposable = () => ({ dispose() {} });
  const record =
    (name) =>
    (...args) => {
      calls.push([name, args[0]]);
      return disposable();
    };
  const monaco = {
    MarkerSeverity: { Error: 8, Warning: 4 },
    languages: {
      CompletionItemKind: { Snippet: 27 },
      CompletionItemInsertTextRule: { InsertAsSnippet: 4 },
      register: record("register"),
      setLanguageConfiguration: record("configuration"),
      setMonarchTokensProvider: record("tokens"),
      registerCompletionItemProvider: record("completion"),
      registerHoverProvider: record("hover"),
      registerDefinitionProvider: record("definition"),
      registerReferenceProvider: record("references"),
      registerRenameProvider: record("rename"),
    },
    editor: {
      onDidCreateModel: disposable,
      onDidChangeModelLanguage: disposable,
      getModels: () => [],
      setModelMarkers() {},
    },
  };
  const adapter = registerOsl(monaco, core.parseHcl);
  assert.equal(OSL_LANGUAGE_ID, "osl");
  assert.deepEqual(calls[0], ["register", calls[0][1]]);
  assert.equal(calls[0][1].id, "osl");
  for (const name of [
    "configuration",
    "tokens",
    "completion",
    "hover",
    "definition",
    "references",
    "rename",
  ])
    assert(
      calls.some(([call, language]) => call === name && language === "osl"),
      name,
    );
  assert.deepEqual(
    adapter.service.completions("pi", 2).map((c) => c.label),
    ["pick"],
  );
  adapter.dispose();
});

test("declarations type-check for a browser consumer (bundler resolution)", () => {
  const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
  const result = spawnSync(
    process.execPath,
    [tsc, "-p", "fixtures/package-consumer/tsconfig.browser.json"],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test("declarations type-check for a Node ESM consumer (module nodenext)", () => {
  const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
  const result = spawnSync(
    process.execPath,
    [tsc, "-p", "fixtures/package-consumer/tsconfig.json"],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test("the packaged CLI entry verifies a definition", () => {
  const result = spawnSync(
    process.execPath,
    [manifest.bin["osl-verify"], "--json", "examples/research.osl"],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout)[0].valid, true);
});
