import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { compileHcl } from "../index.ts";
import { ProgramSchema } from "./index.ts";
import { verifyProgram } from "../verifier/index.ts";
import { serializeProgramToHcl } from "../serialize-hcl.ts";
import { OneOfResourceSchema } from "./one-of.ts";
import { OneOfAnswerSchema } from "./one-of-answer.ts";
const source = readFileSync("examples/oneof-natural.qsl", "utf8");
const base = {
  kind: "oneOf",
  name: "Q",
  prompt: "Choose",
  choices: { kind: "static", choices: [{ value: false, label: "No" }] },
};
const empty = {
  value: null,
  selected: null,
  answered: false,
  presented: true,
  otherText: null,
  noAnswer: null,
  entryTrace: null,
};
describe("oneOf natural contract", () => {
  it("lowers direct comprehensions and predicate shorthand, retaining provenance and round-trip IR", async () => {
    const p = ProgramSchema.parse((await compileHcl(source)).program);
    expect(verifyProgram(p).triage).toEqual([]);
    expect(p[1]).toMatchObject({
      choices: { kind: "expression" },
      validation: [{ kind: "expression" }],
      source: { startLine: 1, endLine: 4 },
    });
    const serialized = serializeProgramToHcl(p);
    expect(serialized).toContain("choices = [for option in Options.value");
    expect(ProgramSchema.parse((await compileHcl(serialized)).program)).toEqual(
      p,
    );
  });
  it("retains static choice provenance and legacy expression wrappers", async () => {
    const p = ProgramSchema.parse(
      (
        await compileHcl(
          `oneOf "Q" {\n prompt = "Choose"\n choices = [{value=false,label="No",source={startLine=2,endLine=2}}]\n}`,
        )
      ).program,
    );
    expect(p[0]).toMatchObject({
      choices: { choices: [{ source: { startLine: 2 } }] },
    });
    expect(
      ProgramSchema.parse((await compileHcl(serializeProgramToHcl(p))).program),
    ).toEqual(p);
    const wrapped = source.replace(
      "choices = [for option in Options.value : option]",
      'choices = {kind="expression",expression=Options.value}',
    );
    expect(
      verifyProgram(ProgramSchema.parse((await compileHcl(wrapped)).program))
        .triage,
    ).toEqual([]);
  });
  it.each([
    { prompt: "<p> </p>" },
    { input: { widget: "slider" } },
    { input: { mask: "X" } },
    { input: { randomize: true, alphabetize: true } },
    { validation: [{ kind: "min", value: 1 }] },
    { noAnswer: { code: "skip", label: "Skip", optional: false } },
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
        choices: [{ value: 1, label: "A", exclusive: true }],
      },
    },
    { source: { startLine: 4, endLine: 1 } },
  ])("rejects incompatible configuration %j", (patch) => {
    expect(OneOfResourceSchema.safeParse({ ...base, ...patch }).success).toBe(
      false,
    );
  });
  it.each([
    "validation = 42",
    'validation = [{kind="min",value=1}]',
    'noAnswer = {code="skip",label="Skip",optional=true}',
  ])(
    "rejects authored configuration instead of dropping it: %s",
    async (extra) => {
      expect(
        (
          await compileHcl(
            `oneOf "Q" {\n prompt="Choose"\n choices=[{value=1,label="One"}]\n ${extra}\n}`,
          )
        ).error,
      ).toContain("oneOf");
    },
  );
  it("reports known wrong dynamic shape and unavailable members", async () => {
    const invalidSources = [
      source.replace(
        'expression = [{ value = true, label = "Yes" }, { value = false, label = "No" }]',
        'expression = [{ label = "Missing value" }]',
      ),
      source.replace("Consent.selected", "Consent.missing"),
    ];
    for (const text of invalidSources) {
      const result = await compileHcl(text);
      expect(result.error).toBeUndefined();
      expect(
        verifyProgram(ProgramSchema.parse(result.program)).triage.length,
      ).toBeGreaterThan(0);
    }
  });
  it("checks selection source kind and preserves forward scope", () => {
    const p = ProgramSchema.parse([
      { ...base, choices: { kind: "fromSelections", sourceName: "C" } },
      { kind: "compute", name: "C", type: "array", expression: "[1]" },
    ]);
    expect(
      verifyProgram(p).triage.some((f) =>
        f.reasons.some((r) => r.includes("selection-producing")),
      ),
    ).toBe(true);
  });
  it("validates complete false/zero/empty-string, opt-out, pending, skipped and auto-set snapshots", () => {
    expect(OneOfAnswerSchema.parse(empty)).toEqual(empty);
    expect(
      OneOfAnswerSchema.safeParse({ ...empty, presented: false }).success,
    ).toBe(true);
    expect(
      OneOfAnswerSchema.safeParse({ ...empty, entryTrace: [] }).success,
    ).toBe(true);
    expect(
      OneOfAnswerSchema.safeParse({
        ...empty,
        answered: true,
        noAnswer: "preferNot",
      }).success,
    ).toBe(true);
    for (const value of [false, 0, ""])
      for (const presented of [true, false])
        expect(
          OneOfAnswerSchema.safeParse({
            ...empty,
            value,
            selected: { value, label: "Resolved" },
            answered: true,
            presented,
          }).success,
        ).toBe(true);
    expect(
      OneOfAnswerSchema.safeParse({
        ...empty,
        value: "other",
        selected: { value: "other", label: "Other" },
        answered: true,
        otherText: "Something else",
        entryTrace: [0, 4, 9],
      }).success,
    ).toBe(true);
  });
  it.each([
    { answered: true },
    { otherText: "orphan" },
    { entryTrace: [-1] },
    { entryTrace: [1.5] },
    { value: 1, selected: { value: "1", label: "Wrong type" }, answered: true },
    {
      value: 1,
      selected: { value: 1, label: "One" },
      answered: true,
      noAnswer: "skip",
    },
    {
      value: 1,
      selected: {
        value: 1,
        label: "One",
        source: { startLine: 1, endLine: 1 },
      },
      answered: true,
    },
  ])("rejects inconsistent answer snapshot %j", (patch) => {
    expect(OneOfAnswerSchema.safeParse({ ...empty, ...patch }).success).toBe(
      false,
    );
  });
});

// Independent regression: declaration summaries must agree with closed output lookup.
import { resourceMembers } from "../expressions/members.ts";
import { createLanguageService } from "../../../qsl-language-service/src/index.ts";
it("uses the output snapshot contract in declaration hovers", () => {
  const source =
    'oneOf "Pick" {\n prompt = "Pick"\n choices = [{value = 1, label = "One"}]\n}';
  const hover = createLanguageService().hover(
    source,
    source.indexOf("Pick") + 1,
  );
  expect(hover?.markdown).toContain("Pick.selected");
  expect(
    resourceMembers("oneOf").find((m) => m.name === "selected")?.description,
  ).toContain("resolved-label");
  expect(
    OneOfAnswerSchema.safeParse({
      value: null,
      selected: null,
      answered: false,
      presented: false,
      otherText: null,
      noAnswer: null,
      entryTrace: [-1],
    }).success,
  ).toBe(false);
});
