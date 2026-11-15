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
const german = "examples/translations.de.translations.json";

test("the verifier reports missing translations per locale through the CLI", () => {
  const alone = cli("--json", survey);
  assert.equal(alone.status, 0, alone.stderr);
  const [report] = JSON.parse(alone.stdout);
  assert.equal(report.valid, true);
  assert.deepEqual(report.translations.targetLocales, ["fr", "de"]);
  assert.equal(report.translations.sourceLocale, "en");
  assert.equal(report.translations.complete, false);
  assert.equal(report.translations.locales.fr.missing.length, 0);
  assert.equal(report.translations.locales.fr.complete, true);
  assert.equal(report.translations.locales.de.missing.length, 12);
  assert.deepEqual(report.translations.locales.de.missing[0], {
    element: "@metadata",
    kind: "metadata",
    field: "name",
    text: "Local activities",
    path: "program[0].name",
  });
  // One warning per element for the locale that is missing; none for fr.
  assert.deepEqual(
    report.diagnostics.map((d) => [d.severity, d.code]),
    Array(5).fill(["warning", "medium"]),
  );
  assert(report.diagnostics.every((d) => d.message.includes("missing de")));
  const text = cli(survey);
  assert.match(text.stdout, /fr: 12\/12 translated, 0 missing/);
  assert.match(text.stdout, /de: 0\/12 translated, 12 missing/);

  const complete = cli("--json", "--translations", german, survey);
  assert.equal(complete.status, 0, complete.stderr);
  const [full] = JSON.parse(complete.stdout);
  assert.deepEqual(full.diagnostics, []);
  assert.equal(full.translations.complete, true);
  assert.equal(full.translations.locales.de.translated, 12);
});

test("a survey with two locales round-trips through the CLI", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "osl-translations-"));
  const program = cli("--print", "program", "--translations", german, survey);
  assert.equal(program.status, 0, program.stderr);
  const compiled = JSON.parse(program.stdout);
  const frequency = compiled.find((r) => r.name === "frequency");
  assert.deepEqual(Object.keys(frequency.translations), ["de", "fr"]);
  assert.equal(
    frequency.translations.fr["choices.weekly.label"],
    "Chaque semaine",
  );
  assert.equal(frequency.translations.de["choices.weekly.label"], "Jede Woche");
  assert.deepEqual(compiled[0].locales, ["fr", "de"]);

  // Definition + translation file → canonical HCL carrying both locales.
  const hcl = cli("--print", "hcl", "--translations", german, survey);
  assert.equal(hcl.status, 0, hcl.stderr);
  const canonical = path.join(dir, "canonical.osl");
  await writeFile(canonical, hcl.stdout);

  // Canonical HCL → the same normalized program, now with no file needed.
  const again = cli("--print", "program", canonical);
  assert.equal(again.status, 0, again.stderr);
  assert.deepEqual(JSON.parse(again.stdout), compiled);
  // …and it is a fixed point of the serializer.
  const twice = cli("--print", "hcl", canonical);
  assert.equal(twice.stdout, hcl.stdout);
  // Both locales are complete in the round-tripped definition alone.
  const verified = cli("--json", canonical);
  assert.equal(verified.status, 0, verified.stderr);
  const [report] = JSON.parse(verified.stdout);
  assert.deepEqual(report.diagnostics, []);
  assert.equal(report.translations.complete, true);
  assert.equal(report.translations.locales.fr.translated, 12);
  assert.equal(report.translations.locales.de.translated, 12);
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
