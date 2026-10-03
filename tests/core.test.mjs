import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { analyze, scan, positionAt } from "@qsl/core";
const fixture = (name) =>
  readFile(new URL(`../fixtures/legacy/${name}`, import.meta.url), "utf8");
const question = (body, kind = "manyOf", id = "Q1") =>
  `${kind} "${id}" {\n${body}\n}`;
const base =
  'prompt = "Choose"\nchoices = [{ value = 1, label = "One" }, { value = 2, label = "Two" }]';
async function expectCode(source, code) {
  const result = await analyze(source);
  assert(
    result.diagnostics.some((d) => d.code === code),
    JSON.stringify(result),
  );
  assert.equal(
    result.program,
    undefined,
    "Never emit an executable program with errors",
  );
  return result;
}
test("canonical examples preserve block order and numeric/string/boolean identities", async () => {
  const result = await analyze(await fixture("examples/weekend.qsl.hcl"));
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(
    result.program.map((r) => r.kind),
    ["metadata", "oneOf", "manyOf", "oneOf"],
  );
  assert.equal(result.program[1].choices.choices[0].value, 1);
  assert.equal(result.program[2].choices.choices[0].value, "walking");
  assert.equal(result.program[3].choices.choices[1].value, false);
});
test("invalid fixture identifies exact fields and resource labels", async () => {
  const source = await fixture("fixtures/diagnostics.qsl.hcl");
  const { diagnostics } = await analyze(source);
  assert.deepEqual(diagnostics.map((d) => d.code).sort(), [
    "boolean-type",
    "duplicate-id",
    "selection-bounds",
  ]);
  const min = diagnostics.find((d) => d.code === "selection-bounds");
  assert.equal(source.slice(min.start, min.end), "min");
  assert.equal(positionAt(source, min.start).line, 3);
});
test("real HCL syntax parser rejects malformed and duplicate attributes", async () => {
  await expectCode(
    await fixture("fixtures/syntax-error.qsl.hcl"),
    "hcl-syntax",
  );
  await expectCode(question(`${base}\nmin = 1\nmin = 2`), "hcl-syntax");
});
test("bounds are integers, positive max and feasible with exclusivity", async () => {
  for (const field of ["min = -1", "max = 0", "min = 1.5", 'max = "2"'])
    await expectCode(question(`${base}\n${field}`), "count-type");
  await expectCode(question(`${base}\nmin = 2\nmax = 1`), "selection-bounds");
  await expectCode(question(`${base}\nmax = 3`), "selection-bounds");
  await expectCode(
    question(
      'prompt = "Pick"\nmin = 2\nchoices = [{value=1, label="A", exclusive=true}, {value=2, label="B", exclusive=true}]',
    ),
    "unreachable-min",
  );
});
test("unsupported behavior fails explicitly instead of silently dropping data", async () => {
  await expectCode(
    question(`${base}\nwhen = Q0.value == 1`),
    "unsupported-field",
  );
  await expectCode('scalar "Q1" { scalar = "text" }', "unsupported-kind");
  await expectCode('name = "wrong root"', "root-construct");
  await expectCode(
    question('prompt = "Hello ${Q0.value}"\nchoices = [{value=1, label="A"}]'),
    "unsupported-template",
  );
  await expectCode(
    question('prompt = "Pick"\nchoices = {kind="fromList", listName="X"}'),
    "unsupported-choice-source",
  );
  await expectCode(
    question('prompt = "Pick"\nchoices = [{value=1, label="A", showIf=true}]'),
    "unsupported-choice-field",
  );
});
test("stable IDs and typed unique codes", async () => {
  await expectCode(question(base, "oneOf", "bad-id"), "invalid-id");
  await expectCode(
    question(base, "oneOf") + "\n" + question(base),
    "duplicate-id",
  );
  await expectCode(
    question(
      'prompt = "Pick"\nchoices = [{value=1, label="A"},{value=1, label="B"}]',
    ),
    "duplicate-choice",
  );
  assert.deepEqual(
    (
      await analyze(
        question(
          'prompt="Pick"\nchoices=[{value=1,label="A"},{value="1",label="B"}]',
        ),
      )
    ).diagnostics,
    [],
  );
});
test("scanner handles comments, escaped quotes, objects, heredocs, CRLF and unfinished input", async () => {
  const source =
    '# oneOf "fake" {}\r\n' +
    question(
      'prompt = <<-TEXT\nA } brace and oneOf "fake" {}\nTEXT\nchoices = [{value=1, label="A \\"quote\\""}]',
    );
  assert.equal(scan(source).length, 1);
  assert.deepEqual(
    scan(source)[0].attributes.map((a) => a.key),
    ["prompt", "choices"],
  );
  assert.deepEqual((await analyze(source)).diagnostics, []);
  assert.equal(scan('oneOf "Q1" {\n pro')[0].closed, false);
});
test("required fields and missing/extra metadata labels", async () => {
  await expectCode('oneOf "Q1" {}', "required-field");
  await expectCode('metadata "wrong" { name = "A" }', "unexpected-label");
  await expectCode(
    'metadata { name = "A" }\nmetadata { name = "B" }',
    "duplicate-metadata",
  );
  await expectCode("", "empty-survey");
});
