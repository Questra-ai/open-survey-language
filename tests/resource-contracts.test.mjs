import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parse } from "@cdktf/hcl2json";
import {
  RESOURCE_KINDS,
  RESOURCE_SOURCE_PATHS,
  ResourceSchema,
  ProgramSchema,
  isInputResource,
  compileHcl,
  verifyProgram,
  serializeProgramToHcl,
} from "@questra-ai/osl-core";
import {
  EXPRESSION_MEMBERS,
  resourceMembers,
  resourceKindExposesMember,
} from "@questra-ai/osl-core/expressions";
import {
  createLanguageService,
  hclAttributesForKind,
} from "@questra-ai/osl-language-service";
const service = createLanguageService(parse);
const overrides = JSON.parse(
  await readFile("fixtures/output-contract-overrides.json", "utf8"),
);
const baseline = JSON.parse(
  await readFile("fixtures/resource-members.json", "utf8"),
);

// resource-members.json lists, per kind, only the members that differ from
// "not available" (`[false, null]`); every other member defaults to that. A kind
// that gains or loses a member still fails until its entry changes. Kinds are
// compared as sets: the fixture's key order is not a contract.
test("every kind keeps its output applicability and cardinality contract", () => {
  assert.deepEqual(
    RESOURCE_KINDS.map((r) => r.kind).sort(),
    ["page", ...Object.keys(baseline)].sort(),
  );
  for (const r of RESOURCE_KINDS) {
    const expected = {
      ...Object.fromEntries(
        EXPRESSION_MEMBERS.map((m) => [m.name, [false, null]]),
      ),
      ...baseline[r.kind],
      ...overrides[r.kind],
    };
    assert.deepEqual(
      Object.fromEntries(
        resourceMembers(r.kind).map((m) => [
          m.name,
          [
            resourceKindExposesMember(r.kind, m.name) ?? null,
            m.returnsArrayOnKind?.(r.kind) ?? null,
          ],
        ]),
      ),
      expected,
      r.kind,
    );
    for (const name of Object.keys(r.outputs ?? {})) {
      assert(
        EXPRESSION_MEMBERS.some((m) => m.name === name),
        `${r.kind}.${name} lacks member documentation`,
      );
    }
    for (const m of EXPRESSION_MEMBERS)
      assert.equal(
        resourceKindExposesMember(r.kind, m.name) ?? null,
        expected[m.name][0],
      );
  }
});

test("registry schemas and input metadata cover every fixture resource, including recursive bodies", async () => {
  assert.equal(
    new Set(RESOURCE_KINDS.map((r) => r.kind)).size,
    RESOURCE_KINDS.length,
  );
  const inputKinds = new Set([
    "text",
    "number",
    "date",
    "time",
    "textList",
    "numberList",
    "radio",
    "checkbox",
    "rank",
    "radioGrid",
    "checkboxGrid",
    "numberGrid",
    "textGrid",
    "maxdiff",
    "conjoint",
    "recording",
    "textHighlight",
  ]);
  const program = ProgramSchema.parse(
    (await compileHcl(await readFile("examples/all-resources.osl", "utf8")))
      .program,
  );
  const seen = new Set();
  function visit(resources) {
    for (const r of resources) {
      seen.add(r.kind);
      const spec = RESOURCE_KINDS.find((k) => k.kind === r.kind);
      assert.deepEqual(ResourceSchema.parse(r), spec.schema.parse(r));
      assert.equal(isInputResource(r), inputKinds.has(r.kind), r.kind);
      assert.equal(spec.inputBinding === true, inputKinds.has(r.kind), r.kind);
      if (isInputResource(r)) {
        const { prompt, ...withoutPrompt } = r;
        assert.equal(
          spec.schema.safeParse(withoutPrompt).success,
          false,
          r.kind,
        );
        // A typed value has nothing to order and its opt-outs are `optOut`;
        // a best-worst or conjoint screen is always answered, and the
        // research questions take no autoSet. A choice question orders with
        // `order`, and "Don't know" on it is a choice.
        const noInputOrNoAnswer = ["input", "noAnswer"];
        const omitted = {
          text: noInputOrNoAnswer,
          number: noInputOrNoAnswer,
          date: noInputOrNoAnswer,
          time: noInputOrNoAnswer,
          textList: noInputOrNoAnswer,
          numberList: noInputOrNoAnswer,
          maxdiff: [...noInputOrNoAnswer, "optional", "autoSet"],
          conjoint: [...noInputOrNoAnswer, "optional", "autoSet"],
          textHighlight: [...noInputOrNoAnswer, "autoSet"],
          recording: [...noInputOrNoAnswer, "autoSet"],
          radio: noInputOrNoAnswer,
          checkbox: noInputOrNoAnswer,
          rank: noInputOrNoAnswer,
          radioGrid: noInputOrNoAnswer,
          checkboxGrid: noInputOrNoAnswer,
          numberGrid: noInputOrNoAnswer,
          textGrid: noInputOrNoAnswer,
        };
        if (!omitted[r.kind]?.includes("optional"))
          assert.equal(
            spec.schema.safeParse({ ...r, optional: "yes" }).success,
            false,
            r.kind,
          );
        for (const f of [
          "prompt",
          "input",
          "validation",
          "autoSet",
          "noAnswer",
          "optional",
        ])
          assert.equal(
            hclAttributesForKind(r.kind).has(f),
            !omitted[r.kind]?.includes(f),
            `${r.kind}.${f}`,
          );
      }
      if (r.kind === "group" || r.kind === "forEach") visit(r.body);
    }
  }
  visit(program);
  assert.deepEqual([...seen].sort(), RESOURCE_KINDS.map((r) => r.kind).sort());
});

test("every kind offers exactly its members in completion and hover", () => {
  for (const r of RESOURCE_KINDS.filter((r) => r.authoring === "named")) {
    const expected = {
      ...Object.fromEntries(
        EXPRESSION_MEMBERS.map((m) => [m.name, [false, null]]),
      ),
      ...baseline[r.kind],
      ...overrides[r.kind],
    };
    // A loop's `item` and `index` are the current pass, inside its body.
    const [source, close] =
      r.kind === "forEach"
        ? [
            `forEach "Subject" {\n over = [1]\n var "Probe" {\n expression = Subject.`,
            "\n}\n}",
          ]
        : [
            `${r.kind} "Subject" {}\nvar "Probe" {\n expression = Subject.`,
            "\n}",
          ];
    assert.deepEqual(
      service
        .completions(source + "value" + close, source.length)
        .map((c) => c.label),
      EXPRESSION_MEMBERS.filter((m) => expected[m.name][0] !== false).map(
        (m) => m.name,
      ),
      r.kind,
    );
    for (const [name, [available]] of Object.entries(expected)) {
      if (available === false) continue;
      const text = source + name + close;
      assert(
        service.hover(text, source.length + 1)?.markdown.includes(name),
        `${r.kind}.${name}`,
      );
    }
  }
});

test("a terminate names its outcome by reference, and the reference must resolve", async () => {
  const result = await compileHcl(
    'outcome "screenedOut" { disposition = "screenOut" }\nterminate "Exit" { outcome = screenedOut }',
  );
  const program = ProgramSchema.parse(result.program);
  assert.equal(program[1].outcome, "screenedOut");
  assert.equal(verifyProgram(program).triage.length, 0);
  assert(serializeProgramToHcl(program).includes("outcome = screenedOut"));
  assert.deepEqual(
    await compileHcl(serializeProgramToHcl(program)).then((r) => r.program),
    program,
  );

  // A quoted name or a member is not a reference.
  for (const written of ['"screenedOut"', "outcome.screenedOut"])
    assert.match(
      (
        await compileHcl(
          `outcome "screenedOut" { disposition = "screenOut" }\nterminate "Exit" { outcome = ${written} }`,
        )
      ).error,
      /outcome must name a declared outcome without quotes/,
    );
  // Optional: a terminate with none ends with the built-in screenOut.
  const bare = ProgramSchema.parse(
    (await compileHcl('terminate "Exit" {}')).program,
  );
  assert.equal(bare[0].outcome, undefined);
  assert.equal(verifyProgram(bare).triage.length, 0);
  assert.equal(serializeProgramToHcl(bare).includes("outcome"), false);
  // Resolved whether or not the survey declares any outcome.
  const unknown = ProgramSchema.parse(
    (await compileHcl('terminate "Exit" { outcome = unknown }')).program,
  );
  assert.deepEqual(verifyProgram(unknown).triage, [
    {
      path: "program[0].outcome",
      level: "low",
      reasons: ['outcome "unknown" is not declared'],
    },
  ]);
});

test("schema-linked validation checks constraint expression references", async () => {
  const result = await compileHcl(
    'text "Q" {\n prompt = "Q"\n validation = [{expression = Missing.value > 0}]\n}',
  );
  const program = ProgramSchema.parse(result.program);
  assert.equal(program[0].validation[0].expression, "Missing.value > 0");
  assert(
    verifyProgram(program).triage.some((f) =>
      f.reasons.some((r) => r.includes("Missing")),
    ),
  ); // Preserve the verifier default severity.
});

test("manifest source catalog covers exactly the registered kinds", () => {
  assert.deepEqual(
    Object.keys(RESOURCE_SOURCE_PATHS).sort(),
    RESOURCE_KINDS.map((r) => r.kind).sort(),
  );
});
