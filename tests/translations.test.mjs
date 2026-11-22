import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";

const cli = (...args) =>
  spawnSync(process.execPath, ["packages/osl-cli/dist/cli.js", ...args], {
    encoding: "utf8",
  });
const survey = "examples/translations.osl";
const french = "examples/translations.fr.translations.json";
const german = "examples/translations.de.translations.json";

test("the verifier reports missing translations per locale through the CLI", async () => {
  const alone = cli("--json", survey);
  assert.equal(alone.status, 0, alone.stderr);
  const [bare] = JSON.parse(alone.stdout);
  assert.equal(bare.valid, true);
  assert.deepEqual(bare.diagnostics, []);
  assert.equal(bare.translations, undefined);

  const dir = await mkdtemp(path.join(tmpdir(), "osl-translations-"));
  const partial = path.join(dir, "partial.de.translations.json");
  const file = JSON.parse(await readFile(german, "utf8"));
  delete file.translations.frequency;
  await writeFile(partial, JSON.stringify(file));
  const missing = cli(
    "--json",
    "--translations",
    french,
    "--translations",
    partial,
    survey,
  );
  assert.equal(missing.status, 0, missing.stderr);
  const [report] = JSON.parse(missing.stdout);
  assert.equal(report.valid, true);
  assert.deepEqual(report.translations.targetLocales, ["de", "fr"]);
  assert.equal(report.translations.sourceLocale, "en");
  assert.equal(report.translations.complete, false);
  assert.equal(report.translations.locales.fr.complete, true);
  assert.equal(report.translations.locales.de.missing.length, 4);
  assert.deepEqual(report.translations.locales.de.missing[3], {
    element: "frequency",
    kind: "radio",
    field: "prompt",
    text: "How often do you take part in local activities?",
    path: "program[2].prompt",
  });
  // One warning for the element whose German translation is missing.
  assert.deepEqual(
    report.diagnostics.map((d) => [d.severity, d.code]),
    [["warning", "medium"]],
  );
  assert(report.diagnostics[0].message.includes("missing de"));
  const text = cli("--translations", french, "--translations", partial, survey);
  assert.match(text.stdout, /fr: 11\/11 translated, 0 missing/);
  assert.match(text.stdout, /de: 7\/11 translated, 4 missing/);

  const complete = cli(
    "--json",
    "--translations",
    french,
    "--translations",
    german,
    survey,
  );
  assert.equal(complete.status, 0, complete.stderr);
  const [full] = JSON.parse(complete.stdout);
  assert.deepEqual(full.diagnostics, []);
  assert.equal(full.translations.complete, true);
  assert.equal(full.translations.locales.fr.translated, 11);
  assert.equal(full.translations.locales.de.translated, 11);
});

test("a translated survey round-trips through the CLI, its translations staying in files", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "osl-translations-"));
  const program = cli("--print", "program", "--translations", german, survey);
  assert.equal(program.status, 0, program.stderr);
  const compiled = JSON.parse(program.stdout);
  assert(compiled.every((r) => !("translations" in r)));

  const hcl = cli("--print", "hcl", "--translations", german, survey);
  assert.equal(hcl.status, 0, hcl.stderr);
  const canonical = path.join(dir, "canonical.osl");
  await writeFile(canonical, hcl.stdout);

  // Canonical HCL → the same normalized program…
  const again = cli("--print", "program", canonical);
  assert.equal(again.status, 0, again.stderr);
  assert.deepEqual(JSON.parse(again.stdout), compiled);
  // …and it is a fixed point of the serializer.
  const twice = cli("--print", "hcl", canonical);
  assert.equal(twice.stdout, hcl.stdout);
  // The same files still translate the round-tripped definition completely.
  const verified = cli(
    "--json",
    "--translations",
    french,
    "--translations",
    german,
    canonical,
  );
  assert.equal(verified.status, 0, verified.stderr);
  const [report] = JSON.parse(verified.stdout);
  assert.deepEqual(report.diagnostics, []);
  assert.equal(report.translations.complete, true);
});

test("translation file errors: mismatched references fail, bad files are usage errors", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "osl-translations-"));
  const broken = path.join(dir, "broken.de.translations.json");
  const file = JSON.parse(await readFile(german, "utf8"));
  file.translations.activities.prompt = "Welche Aktivitäten?";
  file.translations.ghost = { prompt: "?" };
  await writeFile(broken, JSON.stringify(file));
  const result = cli("--json", "--translations", broken, survey);
  assert.equal(result.status, 1, result.stderr);
  const [report] = JSON.parse(result.stdout);
  assert.deepEqual(report.diagnostics.map((d) => [d.severity, d.code]).sort(), [
    ["error", "low"],
    ["warning", "medium"],
  ]);
  assert(
    report.diagnostics.some(
      (d) =>
        d.severity === "error" &&
        d.message.includes("broken.de.translations.json") &&
        d.message.includes("must keep the same references"),
    ),
  );
  assert.equal(report.translations.locales.de.mismatched.length, 1);
  assert.deepEqual(report.translations.locales.de.orphaned, [
    {
      element: "ghost",
      field: "prompt",
      reason: "unknownElement",
      origin: "file",
      file: "broken.de.translations.json",
    },
  ]);

  const notJson = path.join(dir, "bad.translations.json");
  await writeFile(notJson, "{");
  for (const args of [
    ["--translations", notJson, survey],
    ["--translations", "examples/translations.osl", survey],
    ["--translations", survey],
    ["--print", "yaml", survey],
    ["--print", "hcl", survey, "examples/weekend.osl"],
    ["--translations", path.join(dir, "absent.translations.json"), survey],
  ])
    assert.equal(cli(...args).status, 2, args.join(" "));
});
