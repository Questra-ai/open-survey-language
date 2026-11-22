import { describe, expect, it } from "vitest";
import { parse } from "@cdktf/hcl2json";
import {
  compileHcl,
  ProgramSchema,
  verifyProgram,
  serializeProgramToHcl,
} from "../index.ts";
import { CheckboxResourceSchema } from "./checkbox.ts";
import {
  CheckboxAnswerSchema,
  checkboxAnswerSchemaFor,
} from "./checkbox-answer.ts";
import { createLanguageService } from "../../../osl-language-service/src/index.ts";
const choices = [
  { value: "a", label: "A" },
  { value: "b", label: "B" },
  { value: "none", label: "None", exclusive: true as const },
];
const base = {
  kind: "checkbox",
  name: "Pick",
  prompt: "Choose",
  choices: { kind: "static", choices },
};
const source = (fields: string) =>
  `checkbox "Pick" {\n prompt="Choose"\n choices=[{value="a",label="A"},{value="b",label="B"},{value="none",label="None",exclusive=true}]\n ${fields}\n}`;
const answer = (values: string[] | null) => ({
  value: values,
  selected:
    values?.map((value) => ({
      value,
      label: value,
      otherText: null,
      entryTrace: null,
    })) ?? [],
  answered: values !== null,
  presented: true,
  noAnswer: null,
});
describe("checkbox positive minimum and optional empty answers", () => {
  it.each([
    { min: 0 },
    { min: 0, optional: true },
    { min: -1 },
    { min: 1.5 },
    { max: 0 },
    { max: 0, optional: true },
    { max: -1 },
    { max: 1.5 },
    { min: 2, max: 1 },
    { min: 2, max: 1, optional: true },
  ])("rejects impossible bounds in declaration and helper %j", (bounds) => {
    expect(
      CheckboxResourceSchema.safeParse({ ...base, ...bounds }).success,
    ).toBe(false);
    expect(() => checkboxAnswerSchemaFor(bounds, choices)).toThrow();
  });
  it.each([
    "min=0",
    "min=-1",
    "min=1.5",
    "min=0\n optional=true",
    "max=0",
    "min=2\n max=1",
  ])("reports invalid authored bounds %s", async (fields) => {
    const result = await compileHcl(source(fields));
    expect(
      result.error || !ProgramSchema.safeParse(result.program).success,
    ).toBeTruthy();
    expect(
      (await createLanguageService(parse).diagnostics(source(fields)))
        .diagnostics.length,
    ).toBeGreaterThan(0);
  });
  it.each([
    [{}, [], false],
    [{}, ["a"], true],
    [{ optional: true }, [], true],
    [{ min: 2 }, [], false],
    [{ min: 2 }, ["a"], false],
    [{ min: 2 }, ["a", "b"], true],
    [{ min: 2, optional: true }, [], true],
    [{ min: 2, optional: true }, ["a"], false],
    [{ min: 2, optional: true }, ["a", "b"], true],
    [{ max: 1, optional: true }, ["a", "b"], false],
    [{ min: 2, optional: true }, ["none"], false],
    [{}, ["none"], true],
    [{ optional: true }, ["a", "none"], false],
  ] as const)("validates selections %j / %j", (bounds, values, valid) => {
    expect(
      checkboxAnswerSchemaFor(bounds, choices).safeParse(answer([...values]))
        .success,
    ).toBe(valid);
  });
  it("preserves structural pending snapshots and explicit configured opt-out", () => {
    expect(CheckboxAnswerSchema.safeParse(answer([])).success).toBe(true);
    const schema = checkboxAnswerSchemaFor(
      { min: 2, max: 2, noAnswer: { code: "skip", label: "Skip" } },
      choices,
    );
    expect(schema.safeParse(answer(null)).success).toBe(true);
    expect(
      schema.safeParse({ ...answer(null), answered: true, noAnswer: "skip" })
        .success,
    ).toBe(true);
    expect(schema.safeParse({ ...answer([]), noAnswer: "skip" }).success).toBe(
      false,
    );
    expect(
      schema.safeParse({ ...answer(null), answered: true, noAnswer: "unknown" })
        .success,
    ).toBe(false);
  });
  it.each([
    ["default=[]", true],
    ["default=[]\n disabled=true", true],
    ["default=[]\n optional=true", false],
    ["default=[]\n optional=true\n min=2", false],
    ['default=["a"]\n optional=true\n min=2', true],
    ['default=["a","b"]\n optional=true\n min=2', false],
    ['default=["a","b"]\n optional=true\n max=1', true],
    ["default=[]\n optional=true\n validation=[{expression=false}]", true],
    ['default=["a","none"]\n optional=true', true],
  ])(
    "diagnoses static defaults without conflating initialization/submission: %s",
    async (fields, invalid) => {
      const p = ProgramSchema.parse((await compileHcl(source(fields))).program);
      expect(verifyProgram(p).lowCount > 0).toBe(invalid);
      expect(
        ProgramSchema.parse(
          (await compileHcl(serializeProgramToHcl(p))).program,
        ),
      ).toEqual(p);
    },
  );
  it("does not change rank's zero minimum", () => {
    expect(
      ProgramSchema.safeParse([
        { ...base, kind: "rank", min: 0, default: "[]" },
      ]).success,
    ).toBe(true);
    expect(
      verifyProgram(
        ProgramSchema.parse([{ ...base, kind: "rank", min: 0, default: "[]" }]),
      ).lowCount,
    ).toBe(0);
  });
});
