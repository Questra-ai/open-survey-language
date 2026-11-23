import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import {
  compileHcl,
  ProgramSchema,
  serializeProgramToHcl,
  verifyProgram,
  CheckboxAnswerSchema,
} from "../index.ts";
import { CheckboxResourceSchema } from "./checkbox.ts";
import { createLanguageService } from "../../../osl-language-service/src/index.ts";
import { parse } from "@cdktf/hcl2json";
const source = readFileSync("fixtures/checkbox-contract.osl", "utf8");
const empty = {
  value: null,
  selected: [],
  answered: false,
  presented: true,
};
const record = (value: string | number | boolean) => ({
  value,
  label: "Resolved",
  otherText: null,
});
const base = {
  kind: "checkbox",
  name: "Pick",
  prompt: "Choose",
  choices: { kind: "static", choices: [{ value: false, label: "No" }] },
};
describe("checkbox aligned contract", () => {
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
      'concat(Options.value, [{value="none",label="None of these",exclusive=true}])',
    ]) {
      const text = `var "Options" {\n expression=[{value=0,label="Zero"},{value=false,label="No"}]\n}\ncheckbox "Pick" {\n prompt="Choose"\n choices=${choices}\n validation=[{expression=length(Pick.value) <= 2}]\n}`;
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
    { order: "rflip" },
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
        choices: [{ value: 1, label: "A", colour: "red" }],
      },
    },
    {
      choices: {
        kind: "static",
        choices: [{ value: 1, label: "A", terminate: { code: "out" } }],
      },
    },
  ])("rejects invalid normalized configuration %j", (patch) => {
    expect(
      CheckboxResourceSchema.safeParse({ ...base, ...patch }).success,
    ).toBe(false);
  });
  it.each([
    'min = "wrong"',
    "validation = 42",
    'validation = [{kind="min",value=1}]',
    'order = "random"',
  ])("rejects authored invalid configuration %s", async (extra) => {
    const result = await compileHcl(
      `checkbox "Pick" {\n prompt="Choose"\n choices=[{value=1,label="One"}]\n ${extra}\n}`,
    );
    expect(
      result.error || !ProgramSchema.safeParse(result.program).success,
    ).toBeTruthy();
  });
  it("checks bounds, defaults, source kind and direct output shape", async () => {
    for (const text of [
      source.replace('default = ["first"]', 'default = ["none", "first"]'),
      source.replace('default = ["first"]', 'default = ["missing"]'),
      source.replace('default = ["first"]', 'default = "first"'),
      source.replace('default = ["first"]', 'default = ["first", "first"]'),
      'var "C" {\n expression=[1]\n}\ncheckbox "Pick" {\n prompt="Choose"\n choices=C.value\n}',
      'checkbox "Pick" {\n prompt="Choose"\n choices=[for x in [1] : {label="Missing value"}]\n}',
    ]) {
      const r = await compileHcl(text);
      expect(
        r.error || verifyProgram(ProgramSchema.parse(r.program)).triage.length,
      ).toBeTruthy();
    }
  });
  it("distinguishes pending, empty, skipped and auto-set", () => {
    for (const presented of [true, false]) {
      expect(CheckboxAnswerSchema.parse({ ...empty, presented })).toEqual({
        ...empty,
        presented,
      });
      expect(
        CheckboxAnswerSchema.safeParse({
          ...empty,
          presented,
          value: [],
          answered: true,
        }).success,
      ).toBe(true);
      const values = [false, 0, "", 1, "1", true, "true"];
      expect(
        CheckboxAnswerSchema.safeParse({
          ...empty,
          presented,
          value: values,
          selected: values.map(record),
          answered: true,
        }).success,
      ).toBe(true);
    }
  });
  it("keeps multiple other texts attached to their own typed values", () => {
    const answer = {
      ...empty,
      value: [1, "1"],
      answered: true,
      selected: [
        { ...record(1), otherText: "Numeric identity" },
        { ...record("1"), otherText: "String identity" },
      ],
    };
    expect(CheckboxAnswerSchema.parse(answer)).toEqual(answer);
  });
  it.each([
    { answered: true },
    { value: [] },
    { selected: [record(1)] },
    { value: [1], selected: [record("1")], answered: true },
    { value: [1, 2], selected: [record(2), record(1)], answered: true },
    { value: [1, 1], selected: [record(1), record(1)], answered: true },
    {
      value: [1],
      selected: [{ ...record(1), exclusive: true }],
      answered: true,
    },
    { otherText: "orphan" },
  ])("rejects inconsistent or leaking snapshot %j", (patch) => {
    expect(CheckboxAnswerSchema.safeParse({ ...empty, ...patch }).success).toBe(
      false,
    );
  });
  it("uses the closed contract for nested types, diagnostics and navigation", async () => {
    const service = createLanguageService(parse);
    const prefix = source + '\nvar "Probe" {\n type="text"\n expression=';
    const text = prefix + "preferencesPick.selected[0].otherText\n}";
    expect((await service.diagnostics(text)).diagnostics).toEqual([]);
    const offset = text.indexOf(
      "preferencesPick.selected[0].otherText",
      source.length,
    );
    expect(service.definition(text, offset + 2)).toBeDefined();
    expect(service.hover(text, offset + 35)?.markdown).toContain("string");
    for (const member of [
      "selected[0].when",
      "selected[0].missing",
      "otherText",
      "selected.label",
    ]) {
      expect(
        (await service.diagnostics(prefix + `preferencesPick.${member}\n}`))
          .diagnostics.length,
      ).toBeGreaterThan(0);
    }
  });
});

import { checkboxAnswerSchemaFor } from "./checkbox-answer.ts";
it("checks resolved membership, count bounds, exclusivity and per-choice auxiliary data without executing a host", () => {
  const choices = [
    { value: 1, label: "One" },
    {
      value: "1",
      label: "Other",
      otherSpecify: { required: true },
    },
    { value: false, label: "None", exclusive: true as const },
  ];
  const schema = checkboxAnswerSchemaFor({ min: 1, max: 2 }, choices);
  const answer = (values: (string | number | boolean)[]) => ({
    ...empty,
    value: values,
    selected: values.map(record),
    answered: true,
  });
  expect(schema.safeParse(empty).success).toBe(true);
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
      },
    ],
  };
  expect(schema.parse(valid)).toEqual(valid);
  expect(
    checkboxAnswerSchemaFor({ optional: true }, choices).safeParse(answer([]))
      .success,
  ).toBe(true);
  expect(() => checkboxAnswerSchemaFor({ min: 3, max: 1 }, choices)).toThrow();
  expect(() =>
    checkboxAnswerSchemaFor({}, [choices[0]!, choices[0]!]),
  ).toThrow();
});
it("validates every documented complete worked state against the example's resolved choices", async () => {
  const states = JSON.parse(
    readFileSync("fixtures/checkbox-answer-states.json", "utf8"),
  );
  const program = ProgramSchema.parse((await compileHcl(source)).program);
  const page = program.find((r) => r.kind === "page")!;
  const resource = page.kind === "page" ? page.body[0]! : page;
  if (resource.kind !== "checkbox" || resource.choices.kind !== "static")
    throw new Error("example changed");
  const schema = checkboxAnswerSchemaFor(resource, resource.choices.choices);
  for (const state of Object.values(states))
    expect(schema.parse(state)).toEqual(state);
});

import { otherSpecifyRequired } from "../index.ts";
it.each([
  ["otherSpecify = true", true],
  ['otherSpecify = { prompt = "Which?" }', true],
  ["otherSpecify = { required = true }", true],
  ["otherSpecify = { required = false }", false],
])(
  "a picked write-in written %s requires text: %s",
  async (setting, required) => {
    const result = await compileHcl(
      `checkbox "Pick" {\n prompt = "Choose"\n choices = [{ value = "other", label = "Other", ${setting} }]\n}`,
    );
    expect(result.error).toBeUndefined();
    const resource = ProgramSchema.parse(result.program)[0]!;
    if (resource.kind !== "checkbox" || resource.choices.kind !== "static")
      throw new Error("expected a checkbox with literal choices");
    const choice = resource.choices.choices[0]!;
    if (!("value" in choice)) throw new Error("expected a choice");
    expect(otherSpecifyRequired(choice)).toBe(required);
    const schema = checkboxAnswerSchemaFor(resource, resource.choices.choices);
    const picked = (otherText: string | null) => ({
      value: ["other"],
      selected: [{ value: "other", label: "Other", otherText }],
      answered: true,
      presented: true,
    });
    expect(schema.safeParse(picked(null)).success).toBe(!required);
    expect(schema.safeParse(picked(" ")).success).toBe(!required);
    expect(schema.safeParse(picked("By boat")).success).toBe(true);
  },
);

it("a choice without otherSpecify has no write-in to require", () => {
  expect(otherSpecifyRequired({})).toBe(false);
});
