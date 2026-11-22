import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { compileHcl } from "../index.ts";
import { ProgramSchema } from "./index.ts";
import { verifyProgram } from "../verifier/index.ts";
import { serializeProgramToHcl } from "../serialize-hcl.ts";
import { RadioResourceSchema } from "./radio.ts";
import { RadioAnswerSchema } from "./radio-answer.ts";
const source = readFileSync("examples/radio-natural.osl", "utf8");
const base = {
  kind: "radio",
  name: "Q",
  prompt: "Choose",
  choices: { kind: "static", choices: [{ value: false, label: "No" }] },
};
const empty = {
  value: null,
  selected: null,
  answered: false,
  presented: true,
};
describe("radio natural contract", () => {
  it("lowers direct comprehensions and predicate shorthand, preserving round-trip IR", async () => {
    const p = ProgramSchema.parse((await compileHcl(source)).program);
    expect(verifyProgram(p).triage).toEqual([]);
    expect(p[1]).toMatchObject({
      choices: { kind: "expression" },
      validation: [{ kind: "expression" }],
    });
    const serialized = serializeProgramToHcl(p);
    expect(serialized).toContain("choices = [for option in options.value");
    expect(ProgramSchema.parse((await compileHcl(serialized)).program)).toEqual(
      p,
    );
  });
  it("retains static choices and tagged expression choices", async () => {
    const p = ProgramSchema.parse(
      (
        await compileHcl(
          `radio "Q" {\n prompt = "Choose"\n choices = [{value=false,label="No"}]\n}`,
        )
      ).program,
    );
    expect(p[0]).toMatchObject({
      choices: { choices: [{ value: false, label: "No" }] },
    });
    expect(
      ProgramSchema.parse((await compileHcl(serializeProgramToHcl(p))).program),
    ).toEqual(p);
    const bare = source.replace(
      "choices = [for option in options.value : option]",
      "choices = options.value",
    );
    expect(
      verifyProgram(ProgramSchema.parse((await compileHcl(bare)).program))
        .triage,
    ).toEqual([]);
  });
  it.each([
    'choices = {kind="expression",expression=options.value}',
    'choices = {kind="static",choices=[{value=1,label="One"}]}',
    'choices = "options"',
  ])("accepts only a literal list or an expression: %s", async (choices) => {
    expect(
      (
        await compileHcl(
          source.replace(
            "choices = [for option in options.value : option]",
            choices,
          ),
        )
      ).error,
    ).toContain(
      'radio "consent" choices must be a list of choices or an expression',
    );
  });
  it.each([
    { prompt: "<p> </p>" },
    { order: "random" },
    { validation: [{ kind: "min", value: 1 }] },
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
    {
      choices: {
        kind: "static",
        choices: [
          { key: "g", label: "G", choices: [{ value: 1, label: "A" }] },
          { value: 1, label: "B" },
        ],
      },
    },
    {
      choices: {
        kind: "static",
        choices: [{ key: "g", label: "G", order: "random", choices: [] }],
      },
    },
  ])("rejects incompatible configuration %j", (patch) => {
    expect(RadioResourceSchema.safeParse({ ...base, ...patch }).success).toBe(
      false,
    );
  });
  it.each(["validation = 42", 'validation = [{kind="min",value=1}]'])(
    "rejects authored configuration instead of dropping it: %s",
    async (extra) => {
      expect(
        (
          await compileHcl(
            `radio "Q" {\n prompt="Choose"\n choices=[{value=1,label="One"}]\n ${extra}\n}`,
          )
        ).error,
      ).toContain("radio");
    },
  );
  it("reports known wrong dynamic shape and unavailable members", async () => {
    const invalidSources = [
      source.replace(
        'expression = [{ value = true, label = "Yes" }, { value = false, label = "No" }]',
        'expression = [{ label = "Missing value" }]',
      ),
      source.replace("consent.selected", "consent.missing"),
    ];
    for (const text of invalidSources) {
      const result = await compileHcl(text);
      expect(result.error).toBeUndefined();
      expect(
        verifyProgram(ProgramSchema.parse(result.program)).triage.length,
      ).toBeGreaterThan(0);
    }
  });
  it("validates complete false/zero/empty-string, pending, skipped and auto-set snapshots", () => {
    expect(RadioAnswerSchema.parse(empty)).toEqual(empty);
    expect(
      RadioAnswerSchema.safeParse({ ...empty, presented: false }).success,
    ).toBe(true);
    for (const value of [false, 0, ""])
      for (const presented of [true, false])
        expect(
          RadioAnswerSchema.safeParse({
            ...empty,
            value,
            selected: { value, label: "Resolved", otherText: null },
            answered: true,
            presented,
          }).success,
        ).toBe(true);
    expect(
      RadioAnswerSchema.safeParse({
        ...empty,
        value: "other",
        selected: {
          value: "other",
          label: "Other",
          otherText: "Something else",
        },
        answered: true,
      }).success,
    ).toBe(true);
  });
  it.each([
    { answered: true },
    { otherText: "orphan" },
    {
      value: 1,
      selected: { value: "1", label: "Wrong type", otherText: null },
      answered: true,
    },
    { value: 1, selected: { value: 1, label: "One" }, answered: true },
    {
      value: 1,
      selected: {
        value: 1,
        label: "One",
        otherText: null,
        source: { startLine: 1, endLine: 1 },
      },
      answered: true,
    },
  ])("rejects inconsistent answer snapshot %j", (patch) => {
    expect(RadioAnswerSchema.safeParse({ ...empty, ...patch }).success).toBe(
      false,
    );
  });
});

// Independent regression: declaration summaries must agree with closed output lookup.
import { resourceMembers } from "../expressions/members.ts";
import { createLanguageService } from "../../../osl-language-service/src/index.ts";
it("uses the output snapshot contract in declaration hovers", () => {
  const source =
    'radio "Pick" {\n prompt = "Pick"\n choices = [{value = 1, label = "One"}]\n}';
  const hover = createLanguageService().hover(
    source,
    source.indexOf("Pick") + 1,
  );
  expect(hover?.markdown).toContain("Pick.selected");
  expect(
    resourceMembers("radio").find((m) => m.name === "selected")?.description,
  ).toContain("otherText");
});
