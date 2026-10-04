import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { compileHcl } from "../index.ts";
import { ProgramSchema } from "./index.ts";
import { ChoiceListResourceSchema, choiceListOutputs } from "./choice-list.ts";
import { verifyProgram } from "../verifier/index.ts";
import { serializeProgramToHcl } from "../serialize-hcl.ts";
import { buildResourceScopes } from "./scopes.ts";
import { resourceTypeEnvironment } from "../expressions/type-environment.ts";
import { formatValueType } from "../expressions/value-types.ts";
const source = readFileSync("examples/choicelist-output.qsl", "utf8");
describe("choiceList expression output", () => {
  it("rejects malformed entries instead of silently dropping dictionary data", async () => {
    const result = await compileHcl(
      'choiceList "D" { choices = [42, {value=1,label="One"}] }',
    );
    expect(result.error).toContain("only choice objects");
  });
  it("retains both provenance spans, round-trips and resolves typed native choices", async () => {
    const { program } = await compileHcl(source);
    const p = ProgramSchema.parse(program);
    expect(verifyProgram(p).triage).toEqual([]);
    expect(p[0]).toMatchObject({
      source: { startLine: 1 },
      choices: [{ source: { startLine: 2 } }, {}],
    });
    expect(
      ProgramSchema.parse((await compileHcl(serializeProgramToHcl(p))).program),
    ).toEqual(p);
    const scopes = buildResourceScopes(p);
    const type = resourceTypeEnvironment(
      scopes,
      scopes.byPath.get("program[1]")!,
    ).resolve("Dictionary", "choices");
    expect(formatValueType(type)).toContain("Array<");
    expect(formatValueType(type)).toContain("value: string");
  });
  it("exports detached unevaluated configuration and no respondent state", () => {
    const resource = ChoiceListResourceSchema.parse({
      kind: "choiceList",
      name: "D",
      choices: [{ value: false, label: "${Q.value}", showIf: "Q.answered" }],
    });
    const output = choiceListOutputs(resource);
    expect(Object.keys(output)).toEqual(["choices"]);
    expect(output.choices[0]).toEqual(resource.choices[0]);
    output.choices[0]!.label = "Changed";
    expect(resource.choices[0]!.label).toBe("${Q.value}");
  });
  it("rejects typed duplicates and reversed resource/choice provenance", () => {
    const base = {
      kind: "choiceList",
      name: "D",
      choices: [
        { value: 1, label: "One" },
        { value: "1", label: "String" },
      ],
    };
    expect(ChoiceListResourceSchema.safeParse(base).success).toBe(true);
    expect(
      ChoiceListResourceSchema.safeParse({
        ...base,
        choices: [base.choices[0], base.choices[0]],
      }).success,
    ).toBe(false);
    expect(
      ChoiceListResourceSchema.safeParse({
        ...base,
        source: { startLine: 3, endLine: 1 },
      }).success,
    ).toBe(false);
    expect(
      ChoiceListResourceSchema.safeParse({
        ...base,
        choices: [
          { value: 1, label: "One", source: { startLine: 3, endLine: 1 } },
        ],
      }).success,
    ).toBe(false);
  });
  it.each(["value", "answered", "presented", "selected", "missing"])(
    "rejects unavailable dictionary member %s",
    async (member) => {
      const p = ProgramSchema.parse(
        (
          await compileHcl(
            source.replace("Dictionary.choices", `Dictionary.${member}`),
          )
        ).program,
      );
      expect(
        verifyProgram(p).triage.some((f) =>
          f.reasons.some((r) => r.includes("does not expose")),
        ),
      ).toBe(true);
    },
  );
  it("preserves forward references but rejects leaking a loop-local dictionary", async () => {
    const p = ProgramSchema.parse(
      (
        await compileHcl(
          source.slice(source.indexOf("oneOf")) +
            "\n" +
            source.slice(0, source.indexOf("oneOf")),
        )
      ).program,
    );
    expect(verifyProgram(p).triage).toEqual([]);
    const nested = ProgramSchema.parse([
      {
        kind: "forEach",
        name: "L",
        as: "item",
        over: "[1]",
        body: [{ kind: "choiceList", name: "Local", choices: [] }],
      },
      {
        kind: "compute",
        name: "C",
        type: "array",
        expression: "Local.choices",
      },
    ]);
    expect(
      verifyProgram(nested).triage.some((f) =>
        f.reasons.some((r) => r.includes("Local")),
      ),
    ).toBe(true);
  });
});

import { resourceMembers } from "../expressions/members.ts";
import { createLanguageService } from "../../../qsl-language-service/src/index.ts";
it("reports only declared dictionary outputs in hover summaries", () => {
  const source =
    'choiceList "Dictionary" {\n choices = [{value = 1, label = "One"}]\n}';
  const hover = createLanguageService().hover(
    source,
    source.indexOf("Dictionary") + 1,
  );
  expect(hover?.markdown).toContain("Dictionary.choices");
  expect(hover?.markdown).not.toContain("Dictionary.selected");
  expect(
    resourceMembers("choiceList")
      .filter((m) => m.appliesToKind?.("choiceList") !== false)
      .map((m) => m.name),
  ).toEqual(["choices"]);
});
