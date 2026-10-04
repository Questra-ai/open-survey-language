import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import {
  compileHcl,
  ProgramSchema,
  serializeProgramToHcl,
  verifyProgram,
  ManyOfAnswerSchema,
} from "../index.ts";
import { ManyOfResourceSchema } from "./many-of.ts";
import { createLanguageService } from "../../../qsl-language-service/src/index.ts";
import { parse } from "@cdktf/hcl2json";
const source = readFileSync("examples/manyof-answer.qsl", "utf8");
const empty = {
  value: null,
  selected: [],
  answered: false,
  presented: true,
  noAnswer: null,
};
const record = (value: string | number | boolean) => ({
  value,
  label: "Resolved",
  otherText: null,
  entryTrace: null,
});
const base = {
  kind: "manyOf",
  name: "Pick",
  prompt: "Choose",
  choices: { kind: "static", choices: [{ value: false, label: "No" }] },
};
describe("manyOf aligned contract", () => {
  it("round trips the full example with defaults, annotations and page identities", async () => {
    const result = await compileHcl(source);
    expect(result.error).toBeUndefined();
    const p = ProgramSchema.parse(result.program);
    expect(verifyProgram(p).triage).toEqual([]);
    expect(
      ProgramSchema.parse((await compileHcl(serializeProgramToHcl(p))).program),
    ).toEqual(p);
  });
  it("accepts direct/comprehension choices and predicate shorthand", async () => {
    for (const choices of [
      "Options.value",
      "[for option in Options.value : option]",
      '{kind="expression", expression=Options.value}',
    ]) {
      const text = `compute "Options" {\n type="array"\n expression=[{value=0,label="Zero"},{value=false,label="No"}]\n}\nmanyOf "Pick" {\n prompt="Choose"\n choices=${choices}\n validation=[{expression=length(Pick.value) <= 2}]\n}`;
      const result = await compileHcl(text);
      expect(result.error).toBeUndefined();
      const p = ProgramSchema.parse(result.program);
      expect(verifyProgram(p).triage).toEqual([]);
      expect(
        ProgramSchema.parse(
          (await compileHcl(serializeProgramToHcl(p))).program,
        ),
      ).toEqual(p);
    }
  });
  it.each([
    { prompt: "<p> </p>" },
    { input: { mask: { kind: "email" } } },
    { input: { randomizeRows: true } },
    { input: { randomize: true, alphabetize: true } },
    { input: { orderFrom: "[1]", randomize: true } },
    { validation: [{ kind: "min", value: 1 }] },
    { noAnswer: { code: "skip", label: "Skip", optional: true } },
    { min: -1 },
    { max: 0 },
    { min: 1.5 },
    {
      choices: {
        kind: "static",
        choices: [
          { value: 1, label: "A" },
          { value: 1, label: "B" },
        ],
      },
    },
    {
      choices: {
        kind: "static",
        choices: [{ value: 1, label: "A", when: "true" }],
      },
    },
  ])("rejects invalid normalized configuration %j", (patch) => {
    expect(ManyOfResourceSchema.safeParse({ ...base, ...patch }).success).toBe(
      false,
    );
  });
  it.each([
    'min = "wrong"',
    "validation = 42",
    'validation = [{kind="min",value=1}]',
    'noAnswer = {code="skip",label="Skip",optional=false}',
    "input = {randomizeCols=true}",
  ])("rejects authored invalid configuration %s", async (extra) => {
    const result = await compileHcl(
      `manyOf "Pick" {\n prompt="Choose"\n choices=[{value=1,label="One"}]\n ${extra}\n}`,
    );
    expect(
      result.error || !ProgramSchema.safeParse(result.program).success,
    ).toBeTruthy();
  });
  it("checks bounds, defaults, source kind and direct output shape", async () => {
    for (const text of [
      source.replace("min = 0", "min = 4"),
      source.replace('default = ["first"]', 'default = ["none", "first"]'),
      source.replace('default = ["first"]', 'default = ["missing"]'),
      source.replace('default = ["first"]', 'default = "first"'),
      source.replace('default = ["first"]', 'default = ["first", "first"]'),
      'compute "C" {\n type="array"\n expression=[1]\n}\nmanyOf "Pick" {\n prompt="Choose"\n choices={kind="fromSelections",sourceName="C"}\n}',
      'manyOf "Pick" {\n prompt="Choose"\n choices=[for x in [1] : {label="Missing value"}]\n}',
    ]) {
      const r = await compileHcl(text);
      expect(
        r.error || verifyProgram(ProgramSchema.parse(r.program)).triage.length,
      ).toBeTruthy();
    }
  });
  it("distinguishes pending, empty, opt-out, skipped and auto-set", () => {
    for (const presented of [true, false]) {
      expect(ManyOfAnswerSchema.parse({ ...empty, presented })).toEqual({
        ...empty,
        presented,
      });
      expect(
        ManyOfAnswerSchema.safeParse({
          ...empty,
          presented,
          value: [],
          answered: true,
        }).success,
      ).toBe(true);
      expect(
        ManyOfAnswerSchema.safeParse({
          ...empty,
          presented,
          noAnswer: "preferNot",
          answered: true,
        }).success,
      ).toBe(true);
      const values = [false, 0, "", 1, "1", true, "true"];
      expect(
        ManyOfAnswerSchema.safeParse({
          ...empty,
          presented,
          value: values,
          selected: values.map(record),
          answered: true,
        }).success,
      ).toBe(true);
    }
  });
  it("keeps multiple other texts and typed traces attached to their own typed values", () => {
    const answer = {
      ...empty,
      value: [1, "1"],
      answered: true,
      selected: [
        { ...record(1), otherText: "Numeric identity", entryTrace: [0, 3, 16] },
        { ...record("1"), otherText: "String identity", entryTrace: [] },
      ],
    };
    expect(ManyOfAnswerSchema.parse(answer)).toEqual(answer);
  });
  it.each([
    { answered: true },
    { value: [] },
    { noAnswer: "skip" },
    { selected: [record(1)] },
    { value: [1], selected: [record("1")], answered: true },
    { value: [1, 2], selected: [record(2), record(1)], answered: true },
    { value: [1, 1], selected: [record(1), record(1)], answered: true },
    { value: [], answered: true, noAnswer: "skip" },
    {
      value: [1],
      selected: [{ ...record(1), exclusive: true }],
      answered: true,
    },
    {
      value: [1],
      selected: [{ ...record(1), entryTrace: [-1] }],
      answered: true,
    },
    {
      value: [1],
      selected: [{ ...record(1), entryTrace: [1.2] }],
      answered: true,
    },
    { otherText: "orphan" },
    { entryTrace: [] },
  ])("rejects inconsistent or leaking snapshot %j", (patch) => {
    expect(ManyOfAnswerSchema.safeParse({ ...empty, ...patch }).success).toBe(
      false,
    );
  });
  it("uses the closed contract for nested types, diagnostics and navigation", async () => {
    const service = createLanguageService(parse);
    const prefix = source + '\ncompute "Probe" {\n type="string"\n expression=';
    const text = prefix + "PreferencesPick.selected[0].otherText\n}";
    expect((await service.diagnostics(text)).diagnostics).toEqual([]);
    const offset = text.indexOf(
      "PreferencesPick.selected[0].otherText",
      source.length,
    );
    expect(service.definition(text, offset + 2)).toBeDefined();
    expect(service.hover(text, offset + 35)?.markdown).toContain("string");
    for (const member of [
      "selected[0].showIf",
      "selected[0].missing",
      "entryTrace",
      "otherText",
      "selected.label",
    ]) {
      expect(
        (await service.diagnostics(prefix + `PreferencesPick.${member}\n}`))
          .diagnostics.length,
      ).toBeGreaterThan(0);
    }
  });
});

import { manyOfAnswerSchemaFor } from "./many-of-answer.ts";
it("checks resolved membership, count bounds, exclusivity, opt-out and per-choice auxiliary data without executing a host", () => {
  const choices = [
    { value: 1, label: "One" },
    {
      value: "1",
      label: "Other",
      otherSpecify: { required: true, entryTrace: { intervalSeconds: 0.5 } },
    },
    { value: false, label: "None", exclusive: true as const },
  ];
  const schema = manyOfAnswerSchemaFor(
    { min: 1, max: 2, noAnswer: { code: "skip", label: "Skip" } },
    choices,
  );
  const answer = (values: (string | number | boolean)[]) => ({
    ...empty,
    value: values,
    selected: values.map(record),
    answered: true,
  });
  expect(schema.safeParse(empty).success).toBe(true);
  expect(
    schema.safeParse({ ...empty, noAnswer: "skip", answered: true }).success,
  ).toBe(true);
  expect(
    schema.safeParse({ ...empty, noAnswer: "wrong", answered: true }).success,
  ).toBe(false);
  expect(schema.safeParse(answer([false])).success).toBe(true);
  for (const values of [[], [2], [1, false], [1, "1", false], ["1"]])
    expect(schema.safeParse(answer(values)).success).toBe(false);
  expect(
    schema.safeParse({
      ...answer([1]),
      selected: [{ ...record(1), otherText: "orphan" }],
    }).success,
  ).toBe(false);
  expect(
    schema.safeParse({
      ...answer([1]),
      selected: [{ ...record(1), entryTrace: [] }],
    }).success,
  ).toBe(false);
  expect(
    schema.safeParse({
      ...answer(["1"]),
      selected: [{ ...record("1"), otherText: "  " }],
    }).success,
  ).toBe(false);
  const valid = {
    ...answer([1, "1"]),
    selected: [
      record(1),
      {
        ...record("1"),
        otherText: "  preserved text  ",
        entryTrace: [0, 4, 3],
      },
    ],
  };
  expect(schema.parse(valid)).toEqual(valid);
  expect(manyOfAnswerSchemaFor({}, choices).safeParse(answer([])).success).toBe(
    true,
  );
  expect(() => manyOfAnswerSchemaFor({ min: 3, max: 1 }, choices)).toThrow();
  expect(() => manyOfAnswerSchemaFor({}, [choices[0]!, choices[0]!])).toThrow();
});
it("validates every documented complete worked state against the example's resolved choices", async () => {
  const states = JSON.parse(
    readFileSync("fixtures/manyof-answer-states.json", "utf8"),
  );
  const program = ProgramSchema.parse((await compileHcl(source)).program);
  const resource = program.find((r) => r.kind === "manyOf")!;
  if (resource.kind !== "manyOf" || resource.choices.kind !== "static")
    throw new Error("example changed");
  const schema = manyOfAnswerSchemaFor(resource, resource.choices.choices);
  for (const state of Object.values(states))
    expect(schema.parse(state)).toEqual(state);
});
