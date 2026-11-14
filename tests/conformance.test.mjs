import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { parse } from "@cdktf/hcl2json";
import {
  createLanguageService,
  hclAttributesForKind,
} from "@osl/language-service";
import {
  RESOURCE_KINDS,
  ProgramSchema,
  compileHcl,
  serializeProgramToHcl,
  verifyProgram,
} from "@osl/core";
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
test("all 30 current resource kinds appear in fixture, completion and hover", async () => {
  const text = await readFile("examples/all-resources.osl", "utf8");
  const r = await service.diagnostics(text);
  const kinds = new Set();
  function visit(rs) {
    for (const r of rs) {
      kinds.add(r.kind);
      if (["group", "forEach"].includes(r.kind) && Array.isArray(r.body))
        visit(r.body);
    }
  }
  visit(r.program);
  assert.equal(RESOURCE_KINDS.length, 30);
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
test("schema-derived editor fields support complete cross and all new inputs", () => {
  for (const field of [
    "conceptsPerTask",
    "tasksPerVersion",
    "versions",
    "designFile",
    "versionAssignment",
    "partialProfile",
    "alternativeSpecific",
  ])
    assert(hclAttributesForKind("cross").has(field), field);
  assert(!hclAttributesForKind("cross").has("pickN"));
  for (const [kind, field] of [
    ["conjointPick", "profiles"],
    ["cardSort", "answer"],
    ["textHighlight", "markers"],
    ["group", "randomize"],
    ["table", "rows"],
    ["compute", "expression"],
  ])
    assert(hclAttributesForKind(kind).has(field));
});
test("cross generate/import constraints and expression references share diagnostics", async () => {
  const base = await readFile("examples/cross.osl", "utf8");
  for (const [a, b, expected] of [
    ["versions = 10", "versions = 1000", "schema"],
    ["versions = 10", "pickN = 10", "parse"],
    ["productDesign.assigned", "missingDesign.assigned", "low"],
    [
      'strategy = { algorithm = "balancedOverlap" }',
      'strategy = {algorithm="fictional"}',
      "parse",
    ],
  ]) {
    const r = await service.diagnostics(base.replace(a, b));
    assert(
      r.diagnostics.some((d) => d.severity === "error"),
      `${expected}: ${JSON.stringify(r.diagnostics)}`,
    );
  }
  const p = ProgramSchema.parse((await compileHcl(base)).program);
  const cross = p.find((r) => r.kind === "cross");
  for (const patch of [
    { designFile: "File" },
    { partialProfile: { attributesShown: 3 } },
    { prohibits: [{ unknown: 1 }] },
    { holdouts: [{ concepts: [{ format: "missing", price: 10 }] }] },
    {
      alternativeSpecific: {
        rules: [{ primary: "price", showWhen: { 10: ["format"] } }],
      },
    },
  ])
    assert.equal(
      ProgramSchema.safeParse(
        p.map((r) => (r === cross ? { ...cross, ...patch } : r)),
      ).success,
      false,
      JSON.stringify(patch),
    );
  const valid = ProgramSchema.parse(
    p.map((r) =>
      r === cross
        ? {
            ...cross,
            partialProfile: { attributesShown: 1, alwaysShow: ["format"] },
            holdouts: [
              {
                concepts: [
                  { format: "compact", price: 10 },
                  { format: "large", price: 20 },
                ],
              },
            ],
            alternativeSpecific: {
              rules: [
                {
                  primary: "format",
                  showWhen: { compact: ["price"], large: ["price"] },
                },
              ],
            },
          }
        : r,
    ),
  );
  assert.equal(verifyProgram(valid).lowCount, 0);
});
test("unknown annotations are valid and preserved in compiled output", async () => {
  const source = await readFile("examples/annotations.osl", "utf8");
  const result = await service.diagnostics(source);
  assert.deepEqual(result.diagnostics, []);
  const program = result.program;
  const byName = new Map();
  (function index(resources) {
    for (const r of resources) {
      byName.set(r.kind === "metadata" ? "metadata" : r.name, r);
      if (Array.isArray(r.body) && ["group", "forEach"].includes(r.kind))
        index(r.body);
    }
  })(program);
  assert.deepEqual(byName.get("metadata").annotations, { "study/wave": 3 });
  assert.deepEqual(byName.get("fit").annotations, { "ui/layout": "split" });
  assert.deepEqual(byName.get("sizing").annotations, {
    "ui/component": "mannequin",
    "ui/options": { mirrored: false, zones: ["chest", "waist"] },
  });
  assert.deepEqual(byName.get("chest").tags, ["radio"]);
  assert.deepEqual(byName.get("chest").annotations, { "ui/zone": "chest" });
  assert.deepEqual(byName.get("followUps").annotations, {
    "ui/carousel": true,
  });
  assert.deepEqual(byName.get("detail").annotations, {
    "ui/placeholder": "For example: ${size} is too short",
    "vendor.example/unknown": { anything: [1, "two", null] },
  });
  // Canonical HCL round trip preserves every annotation.
  const again = await compileHcl(serializeProgramToHcl(program));
  assert.equal(again.error, undefined);
  assert.deepEqual(ProgramSchema.parse(again.program), program);
  // Removing every annotation changes nothing else and no verifier finding.
  const strip = (resources) =>
    resources.map(({ annotations, ...rest }) =>
      Array.isArray(rest.body) && ["group", "forEach"].includes(rest.kind)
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
    [["examples/cross.osl"], 0],
    [["fixtures/invalid-cross.osl"], 1],
    [["absent.osl"], 2],
    [[], 2],
    [["example.osl.hcl"], 2],
    [["example.qsl"], 2],
    [["example.qstra"], 2],
  ]) {
    const r = spawnSync(
      process.execPath,
      ["packages/osl-cli/dist/cli.js", "--json", ...args],
      { encoding: "utf8" },
    );
    assert.equal(r.status, exit, r.stderr);
    if (args.some((file) => file.endsWith(".qsl")))
      assert.match(r.stderr, /Usage: osl-verify/);
  }
});

test("shared resource member completion, hover and navigation", async () => {
  const source = await readFile("examples/cross.osl", "utf8");
  const at = source.indexOf("productDesign.assigned");
  assert(
    service
      .completions(source, at + "productDesign.".length)
      .some((c) => c.label === "assigned"),
  );
  assert(
    service
      .hover(source, at + "productDesign.ass".length)
      .markdown.includes("assigned"),
  );
  assert(service.definition(source, at + 3));
  assert(service.references(source, at + 3).length >= 2);
});
