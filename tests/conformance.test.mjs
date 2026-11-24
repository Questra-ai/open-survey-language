import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { parse } from "@cdktf/hcl2json";
import {
  createLanguageService,
  hclAttributesForKind,
} from "@questra-ai/osl-language-service";
import {
  RESOURCE_KINDS,
  ProgramSchema,
  compileHcl,
  serializeProgramToHcl,
  verifyProgram,
} from "@questra-ai/osl-core";
import { STANDARD_FUNCTIONS } from "@questra-ai/osl-core/expressions";
const service = createLanguageService(parse);
const golden = JSON.parse(
  await readFile("fixtures/editor-golden.json", "utf8"),
);
test("shared full-language editor golden contract", async () => {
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
  assert(service.hover(h.source, h.offset).markdown.includes(h.contains));
  const result = await service.diagnostics(d.source);
  assert(
    result.diagnostics.some(
      (e) =>
        e.code === d.code &&
        d.source.slice(e.start, e.end).includes(d.spanText),
    ),
  );
});
test("every example verifies and round-trips through full HCL parser", async () => {
  for (const file of await readdir("examples")) {
    if (!file.endsWith(".osl")) continue;
    const source = await readFile("examples/" + file, "utf8");
    const r = await service.diagnostics(source);
    assert.deepEqual(
      r.diagnostics.filter((d) => d.severity === "error"),
      [],
      file,
    );
    assert(r.program, file);
    const serial = serializeProgramToHcl(r.program);
    const again = await compileHcl(serial);
    assert.equal(again.error, undefined, file);
    assert.deepEqual(ProgramSchema.parse(again.program), r.program, file);
  }
});
test("every registered resource kind appears in fixture, completion and hover", async () => {
  const text = await readFile("examples/all-resources.osl", "utf8");
  const r = await service.diagnostics(text);
  const kinds = new Set();
  function visit(rs) {
    for (const r of rs) {
      kinds.add(r.kind);
      if (Array.isArray(r.body)) visit(r.body);
    }
  }
  visit(r.program);
  assert.deepEqual([...kinds].sort(), RESOURCE_KINDS.map((r) => r.kind).sort());
  assert.deepEqual(
    service
      .completions("", 0)
      .map((c) => c.label)
      .sort(),
    [...kinds].sort(),
  );
  for (const kind of kinds) {
    assert(service.hover(`${kind} "Example" {\n}`, 2)?.markdown.includes(kind));
  }
});
test("schema-derived editor fields support the research elements and all new inputs", () => {
  for (const [kind, field] of [
    ["pick", "from"],
    ["pick", "balanceOn"],
    ["maxdiff", "set"],
    ["conjoint", "profiles"],
    ["conjoint", "attributes"],
    ["textHighlight", "markers"],
    ["recording", "maxSeconds"],
    ["group", "randomize"],
    ["table", "rows"],
    ["var", "expression"],
  ])
    assert(hclAttributesForKind(kind).has(field));
});
test("research edits and expression references share diagnostics", async () => {
  const base = await readFile("examples/research.osl", "utf8");
  for (const [a, b, expected] of [
    ["from = featureDesign.versions", "from = features.versions", "low"],
    ["featureSet.value[0].tasks", "missingSet.value[0].tasks", "low"],
    ['color = "#39B54A"', 'color = "green"', "schema"],
    ['    mostLabel  = "Most important"\n', "", "parse"],
    [
      'text   = "[Our new cleaner](#cleaner)',
      'text   = "[Our new cleaner](#stains)',
      "low",
    ],
  ]) {
    assert.notEqual(base.replace(a, b), base, a);
    const r = await service.diagnostics(base.replace(a, b));
    assert(
      r.diagnostics.some((d) => d.severity === "error" && d.code === expected),
      `${expected}: ${JSON.stringify(r.diagnostics)}`,
    );
  }
});
test("annotations are valid and preserved in compiled output", async () => {
  const source = await readFile("examples/annotations.osl", "utf8");
  const result = await service.diagnostics(source);
  assert.deepEqual(result.diagnostics, []);
  const program = result.program;
  const byName = new Map();
  (function index(resources) {
    for (const r of resources) {
      byName.set(r.kind === "metadata" ? "metadata" : r.name, r);
      if (
        Array.isArray(r.body) &&
        ["page", "group", "forEach"].includes(r.kind)
      )
        index(r.body);
    }
  })(program);
  assert.deepEqual(byName.get("metadata").annotations, {
    "acme/theme": "light",
  });
  assert.deepEqual(byName.get("fit").annotations, { "acme/layout": "split" });
  assert.deepEqual(byName.get("sizing").annotations, {
    "acme/component": "mannequin",
    "acme/options": { mirrored: false, zones: ["chest", "waist"] },
  });
  assert.deepEqual(byName.get("chest").annotations, { "acme/zone": "chest" });
  assert.deepEqual(byName.get("waist").annotations, {
    "acme/zone": "waist",
    "osl/widget": "dropdown",
  });
  assert.deepEqual(byName.get("followUps").annotations, {
    "acme/carousel": true,
  });
  assert.deepEqual(byName.get("detail").annotations, {
    "acme/template": "fit-${zone}",
    "example.org/unknown": { anything: [1, "two", null] },
    "osl/multiline": true,
  });
  // Canonical HCL round trip preserves every annotation.
  const again = await compileHcl(serializeProgramToHcl(program));
  assert.equal(again.error, undefined);
  assert.deepEqual(ProgramSchema.parse(again.program), program);
  // Removing every annotation changes nothing else and no verifier finding.
  const strip = (resources) =>
    resources.map(({ annotations, ...rest }) =>
      Array.isArray(rest.body) &&
      ["page", "group", "forEach"].includes(rest.kind)
        ? { ...rest, body: strip(rest.body) }
        : rest,
    );
  const bare = ProgramSchema.parse(strip(program));
  assert.deepEqual(verifyProgram(bare), verifyProgram(program));
  const authored = await compileHcl(
    source.replace(/^\s*annotations = \{[^{}]*(\{[^{}]*\}[^{}]*)*\}\n/gm, ""),
  );
  assert.deepEqual(ProgramSchema.parse(authored.program), bare);
});
test("CLI exit codes and .osl-only recognition", () => {
  for (const [args, exit] of [
    [["examples/research.osl"], 0],
    [["fixtures/invalid-research.osl"], 1],
    [["absent.osl"], 2],
    [[], 2],
    [["example.osl.hcl"], 2],
    [["example.txt"], 2],
  ]) {
    const r = spawnSync(
      process.execPath,
      ["packages/osl-cli/dist/cli.js", "--json", ...args],
      { encoding: "utf8" },
    );
    assert.equal(r.status, exit, r.stderr);
    if (args.some((file) => file.endsWith(".txt")))
      assert.match(r.stderr, /Usage: osl-verify/);
  }
});

test("shared resource member completion, hover and navigation", async () => {
  const source = await readFile("examples/research.osl", "utf8");
  const at = source.indexOf("featureSet.value[0].tasks");
  assert(
    service
      .completions(source, at + "featureSet.".length)
      .some((c) => c.label === "value"),
  );
  assert(
    service
      .hover(source, at + "featureSet.va".length)
      .markdown.includes("version record"),
  );
  const versions = source.indexOf("featureDesign.versions");
  assert(
    service
      .completions(source, versions + "featureDesign.".length)
      .some((c) => c.label === "versions"),
  );
  assert(service.definition(source, at + 3));
  assert(service.references(source, at + 3).length >= 2);
});
test("the documented word count counts words on either side of a line break", async () => {
  const description = STANDARD_FUNCTIONS.find(
    (f) => f.name === "regex",
  ).description;
  const written =
    /length\(regexall\(("(?:[^"\\]|\\.)*"), story\.value\)\)/.exec(description);
  assert(written, "the regex reference shows how to count words");
  const source = `text "story" {
  prompt     = "Tell us about your last visit."
  validation = [{ expression = ${written[0]} >= 3, message = "Please write at least three words." }]
}
`;
  const compiled = await compileHcl(source);
  assert.equal(compiled.error, undefined);
  assert.deepEqual(
    verifyProgram(ProgramSchema.parse(compiled.program)).triage,
    [],
  );
  // The HCL escapes \t, \n and \r are the same in a JSON string.
  const words = (text) =>
    text.match(new RegExp(JSON.parse(written[1]), "g"))?.length ?? 0;
  assert.equal(words("first\nsecond"), 2);
  assert.equal(words("one two\r\nthree\tfour\n\nfive "), 5);
  assert.equal(words(" \n "), 0);
});
