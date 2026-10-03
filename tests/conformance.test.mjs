import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "@qsl/language-service";
import { analyzeExecutable } from "@qsl/core";
const service = createLanguageService(parse);
const golden = JSON.parse(
  await readFile("fixtures/editor-golden.json", "utf8"),
);
test("shared editor golden contract", async () => {
  const c = golden.completion,
    h = golden.hover,
    d = golden.diagnostic;
  const cs = service.completions(c.source, c.offset);
  assert.deepEqual(
    cs.map((c) => c.label),
    c.labels,
  );
  assert.equal(cs[0].start, c.start);
  assert.equal(cs[0].end, c.end);
  const hover = service.hover(h.source, h.offset);
  assert(hover.markdown.includes(h.contains));
  assert.equal(hover.start, h.start);
  assert.equal(hover.end, h.end);
  const result = await service.diagnostics(d.source);
  assert.deepEqual(result, await analyzeExecutable(d.source));
  assert.equal(result.diagnostics[0].code, d.code);
  assert.equal(
    d.source.slice(result.diagnostics[0].start, result.diagnostics[0].end),
    d.spanText,
  );
});
test("all public examples pass whole-definition admission", async () => {
  for (const file of await readdir("examples")) {
    if (!file.endsWith(".qsl")) continue;
    const r = await service.diagnostics(
      await readFile("examples/" + file, "utf8"),
    );
    assert.deepEqual(r.diagnostics, [], file);
    assert(r.executable, file);
  }
});
test("CLI exits distinguish valid, invalid, and unreadable input", () => {
  for (const [args, exit] of [
    [["examples/recording.qsl"], 0],
    [["fixtures/legacy/fixtures/diagnostics.qsl"], 1],
    [["absent.qsl"], 2],
    [[], 2],
  ]) {
    const r = spawnSync(
      process.execPath,
      ["packages/qsl-cli/dist/cli.js", "--json", ...args],
      { encoding: "utf8" },
    );
    assert.equal(r.status, exit, r.stderr);
    if (args.length) assert(Array.isArray(JSON.parse(r.stdout)));
  }
});
test("reachable-state verifier rejects impossible dynamic subsets and complexity", async () => {
  const text =
    'manyOf "A" {\n prompt="A"\n choices=[{value=1,label="One"},{value=2,label="Two"}]\n}\nmanyOf "B" {\n prompt="B"\n min=2\n choices={kind="fromSelections",sourceName="A"}\n}';
  assert(
    (await service.diagnostics(text)).diagnostics.some(
      (d) => d.code === "unreachable-answer",
    ),
  );
  assert.equal(
    (await service.diagnostics(" ".repeat(262145))).diagnostics[0].code,
    "profile-complexity",
  );
});

test("qsl is the only supported file extension", async () => {
  const manifest = JSON.parse(
    await readFile("packages/qsl-vscode/package.json", "utf8"),
  );
  assert.deepEqual(manifest.contributes.languages[0].extensions, [".qsl"]);
  assert.equal(manifest.contributes.languages[0].filenamePatterns, undefined);
  for (const extension of [".hcl", ".qsl.hcl", ".qstra"]) {
    const result = spawnSync(
      process.execPath,
      ["packages/qsl-cli/dist/cli.js", "examples/recording" + extension],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Usage:.*file\.qsl/);
  }
});
