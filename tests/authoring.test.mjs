import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { analyze, analyzeAuthoring, scan } from "@qsl/core";
import {
  completions,
  hover,
  createLanguageService,
} from "@qsl/language-service";

const fixture = new URL("../examples/connected.qsl.hcl", import.meta.url);
const source = await readFile(fixture, "utf8");
async function rejects(text, code) {
  const r = await analyzeAuthoring(text);
  assert.equal(r.definition, undefined, JSON.stringify(r.diagnostics));
  assert(
    r.diagnostics.some((d) => d.code === code),
    `${code}: ${JSON.stringify(r.diagnostics)}`,
  );
  return r;
}
test("authoring definition preserves canonical declarations and infers scalar/array literal domains without an executable program", async () => {
  const r = await analyzeAuthoring(source);
  assert.deepEqual(r.diagnostics, []);
  assert.equal(r.program, undefined);
  assert.equal(r.definition.profile, "qsl-authoring");
  assert.deepEqual(r.definition.bindings.Eligible, {
    shape: "scalar",
    values: [true, false],
    nullable: false,
  });
  assert.deepEqual(r.definition.bindings.Activities, {
    shape: "array",
    values: ["walking", "cycling", "reading"],
    nullable: false,
  });
  assert.deepEqual(r.definition.bindings.Favourite, {
    shape: "scalar",
    values: ["walking", "cycling", "reading"],
    nullable: true,
  });
  const [reason, exit, favourite] = [
    "terminationReason",
    "terminate",
    "oneOf",
  ].map((k, i) =>
    i === 2
      ? r.definition.resources.at(-1)
      : r.definition.resources.find((x) => x.kind === k),
  );
  assert.equal(reason.disposition, "screenOut");
  assert.equal(exit.when, "Eligible.value == false");
  assert.deepEqual(favourite.choices, {
    kind: "fromSelections",
    sourceName: "Activities",
    order: "sourceOrder",
  });
  assert(
    !Object.hasOwn(favourite.choices, "choices"),
    "Never replace a declaration with all possible respondent choices",
  );
});
test("typed expressions reject wrong scalar types, wrong domains and scalar/array confusion at the expression range", async () => {
  for (const [expr, code] of [
    ['Eligible.value == "false"', "expression-type"],
    ['Activities.value == "walking"', "expression-type"],
    ["contains(Eligible.value, true)", "expression-type"],
    ['contains(Activities.value, "swimming")', "choice-domain"],
    ["contains(Activities.value, 1)", "choice-domain"],
    ['Favourite.value == "swimming"', "choice-domain"],
    ["Activities.value", "expression-type"],
    ["Eligible.selected", "unknown-member"],
    ["Unknown.value == true", "unknown-reference"],
    ["EligibilityExit.value == true", "reference-kind"],
  ]) {
    const text =
      source +
      `\nterminate "LaterExit" {\n code="ineligible"\n when=${expr}\n}`;
    const r = await rejects(text, code),
      d = r.diagnostics.find((d) => d.code === code);
    assert(d.start >= text.lastIndexOf("when=") + 5);
    assert(d.end <= text.length);
  }
  for (const expr of [
    "Eligible.value == true",
    "!Eligible.value",
    'contains(Activities.value, "cycling")',
    'Eligible.answered && (Eligible.value != false || contains(Activities.value, "walking"))',
  ])
    assert.deepEqual(
      (
        await analyzeAuthoring(
          source +
            `\nterminate "LaterExit" {\n code="ineligible"\n when=${expr}\n}`,
        )
      ).diagnostics,
      [],
    );
});
test("references are previous-answer scoped; source names must resolve to a prior manyOf", async () => {
  await rejects(
    source.replace("Eligible.value == false", "Activities.value == false"),
    "forward-reference",
  );
  await rejects(
    source.replace('sourceName = "Activities"', 'sourceName = "Missing"'),
    "unknown-reference",
  );
  await rejects(
    source.replace('sourceName = "Activities"', 'sourceName = "Favourite"'),
    "forward-reference",
  );
  await rejects(
    source.replace('sourceName = "Activities"', 'sourceName = "Eligible"'),
    "reference-kind",
  );
  await rejects(
    source.replace('sourceName = "Activities"', "sourceName = Activities"),
    "source-name",
  );
  await rejects(
    source.replace("Activities.answered", "Favourite.answered"),
    "forward-reference",
  );
});
test("optional/gated arrays require a definite-answer guard for contains; unrelated and OR guards do not narrow", async () => {
  const s = source.replace("min = 1", "optional = true\n  min = 1");
  for (const expr of [
    'contains(Activities.value, "walking")',
    'Eligible.answered && contains(Activities.value, "walking")',
    'Activities.answered || contains(Activities.value, "walking")',
  ])
    await rejects(s.replace("Activities.answered", expr), "nullable-reference");
  for (const expr of [
    'Activities.answered && contains(Activities.value, "walking")',
    'Activities.value != null && contains(Activities.value, "walking")',
  ])
    assert.deepEqual(
      (await analyzeAuthoring(s.replace("Activities.answered", expr)))
        .diagnostics,
      [],
    );
});
test("bounded grammar and declaration validation reject unsupported execution, malformed profiles and mismatched termination codes", async () => {
  for (const expr of [
    'Activities.value[0] == "walking"',
    "length(Activities.value) > 0",
    "Eligible.value ? true : false",
    "Eligible.value === true",
    '"Eligible.value == true"',
    "contains(Activities.value, Eligible.value)",
  ])
    await rejects(
      source.replace("Activities.answered", expr),
      expr.includes("===")
        ? "hcl-syntax"
        : expr.startsWith('"')
          ? "expression-type"
          : "unsupported-expression",
    );
  for (const [before, after, code] of [
    ['order = "sourceOrder"', 'order = "random"', "source-order"],
    ['order = "sourceOrder"', 'order = ["sourceOrder"]', "source-order"],
    ['order = "sourceOrder"', "filter = true", "unsupported-choice-source"],
    ['code = "ineligible"', 'code = "missing"', "termination-code"],
    [
      'disposition = "screenOut"',
      'disposition = ["screenOut"]',
      "termination-disposition",
    ],
    ['disposition = "screenOut"', 'status = "screenOut"', "unsupported-field"],
    [
      'message = "Thank you for your time."',
      'message = "${Eligible.value}"',
      "string-type",
    ],
    ['terminate "EligibilityExit"', 'terminate "Eligible"', "duplicate-id"],
  ])
    await rejects(source.replace(before, after), code);
});
test("real HCL parsing and existing constraints still apply inside the authoring profile", async () => {
  await rejects(source.replace("max = 3", "max = 4"), "selection-bounds");
  await rejects(
    source.replace('value = "cycling"', 'value = "walking"'),
    "duplicate-choice",
  );
  await rejects(
    source.replace(
      'prompt = "Which activities have you tried?"',
      'prompt = "${Eligible.unknown}"',
    ),
    "content-expression",
  );
  await rejects(source.slice(0, -2), "hcl-syntax");
  await rejects(source + "\nstray = 1", "root-construct");
  const attrs = scan(source)
    .find((b) => b.kind === "terminate")
    .attributes.map((a) => a.key);
  assert.deepEqual(
    attrs,
    ["code", "when", "message"],
    "Equality must not be mistaken for an HCL attribute",
  );
});
test("literal domains remain typed through carry-forward chains and sourceOrder/docOrder declarations", async () => {
  const s = source
    .replace('"walking"', "0")
    .replace('"cycling"', '"0"')
    .replace('"reading"', "false")
    .replace('kind = "fromSelections"', 'kind = "fromSelections"')
    .replace('order = "sourceOrder"', 'order = "docOrder"');
  const r = await analyzeAuthoring(s);
  assert.deepEqual(r.diagnostics, []);
  assert.deepEqual(r.definition.bindings.Favourite.values, [0, "0", false]);
  const end =
    '\nmanyOf "Subset" {\n prompt="Subset?"\n choices={kind="fromSelections",sourceName="Activities"}\n}\noneOf "One" {\n prompt="One?"\n choices={kind="fromSelections",sourceName="Subset"}\n}';
  assert.deepEqual(
    (await analyzeAuthoring(s + end)).definition.bindings.One.values,
    [0, "0", false],
  );
});
test("IntelliSense completes prior sources, members, termination codes and typed literals; hover explains inherited shapes", () => {
  const prefix = source.slice(0, source.indexOf('oneOf "Favourite"'));
  const labels = (text) => completions(text, text.length).map((c) => c.label);
  assert.deepEqual(labels(prefix + 'oneOf "F" {\n when = Activities.'), [
    "value",
    "answered",
  ]);
  assert.deepEqual(labels(prefix + 'oneOf "F" {\n when = Eligible.value == '), [
    "true",
    "false",
  ]);
  assert.deepEqual(
    labels(prefix + 'oneOf "F" {\n when = contains(Activities.value, '),
    ['"walking"', '"cycling"', '"reading"'],
  );
  const q =
    prefix + 'oneOf "F" {\n choices={kind="fromSelections", sourceName="Act';
  const c = completions(q, q.length);
  assert.deepEqual(
    c.map((x) => x.label),
    ["Activities"],
  );
  assert.equal(
    q.slice(0, c[0].start) + c[0].insertText,
    q.replace(/Act$/, 'Activities"'),
  );
  assert.deepEqual(labels(prefix + 'oneOf "F" {\n when=Favourite.'), []);
  assert(
    labels(prefix + 'terminate "Exit" {\n code="in').includes("ineligible"),
  );
  assert.match(
    hover(source, source.indexOf("Eligible.value") + 2).markdown,
    /true \| false/,
  );
  assert.match(
    hover(source, source.indexOf("sourceName") + 17).markdown,
    /Array<"walking" \| "cycling" \| "reading">/,
  );
  assert.deepEqual(labels(prefix + 'oneOf "F" {\n prompt="Activities.'), []);
  assert.deepEqual(labels(prefix + "# when=Activities."), []);
});
test("portable authoring service uses an injected parser and does not load a runtime evaluator", async () => {
  const { createLanguageService: portable } =
    await import("../packages/qsl-language-service/dist/browser.js");
  const { parse } = await import("@cdktf/hcl2json");
  const r = await portable(parse).diagnostics(source);
  assert.equal(r.definition.profile, "qsl-authoring");
  assert.deepEqual(r.diagnostics, []);
  assert.equal(typeof createLanguageService, "function");
});
