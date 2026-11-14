import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

// The root manifest is what a pinned git dependency resolves. Self-reference
// exercises exactly the `exports` map and built files a consumer receives.
const manifest = JSON.parse(await readFile("package.json", "utf8"));

test("root exports resolve to built bundles with declarations", async () => {
  assert.equal(manifest.private, true);
  assert.equal(manifest.license, "UNLICENSED");
  assert.deepEqual(Object.keys(manifest.exports), [
    "./core",
    "./language-service",
    "./package.json",
  ]);
  const core = await import("open-survey-language/core");
  const service = await import("open-survey-language/language-service");
  const source = await readFile("examples/research.osl", "utf8");
  const compiled = await core.compileHcl(source);
  assert.equal(compiled.error, undefined);
  const program = core.ProgramSchema.parse(compiled.program);
  assert.equal(core.verifyProgram(program).lowCount, 0);
  const again = await core.compileHcl(core.serializeProgramToHcl(program));
  assert.deepEqual(core.ProgramSchema.parse(again.program), program);
  const invalid = await readFile("fixtures/invalid-cross.osl", "utf8");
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
  const core = await import("open-survey-language/core");
  const annotated = core.ProgramSchema.parse(
    (await core.compileHcl(await readFile("examples/annotations.osl", "utf8")))
      .program,
  );
  assert.deepEqual(annotated[1].annotations, { "ui/layout": "split" });
  const program = core.ProgramSchema.parse(
    (await core.compileHcl(await readFile("examples/translations.osl", "utf8")))
      .program,
  );
  const { file, errors } = core.parseTranslationFile(
    await readFile("examples/translations.de.translations.json", "utf8"),
    "de",
  );
  assert.deepEqual(errors, []);
  assert.equal(core.translationReport(program).locales.de.missing.length, 12);
  const index = core.createTranslationIndex(program, [file]);
  assert.equal(index.report().complete, true);
  assert.equal(
    index.resolve("frequency", "choices.weekly.label", "de").text,
    "Jede Woche",
  );
  assert.equal(index.localize("fr")[0].name, "Activités locales");
  assert.equal(
    core.verifyProgram(program, { translations: [file] }).triage.length,
    0,
  );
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
