import { describe, expect, it } from "vitest";
import * as core from "../index.ts";
import { ChoiceSchema } from "../shared/choice.ts";
import {
  ChoiceListResourceSchema,
  ChoiceListOutputsSchema,
  choiceListOutputs,
} from "./choice-list.ts";
import { PageResourceSchema } from "./page.ts";
const mapping = { startLine: 1, endLine: 2, excerpt: "Questionnaire" };
describe("questionnaire source mappings are not part of a definition", () => {
  it("has no source-mapping schema and no `source` in configuration outputs", () => {
    expect(core).not.toHaveProperty("DocSpanSchema");
    expect(ChoiceSchema.shape).not.toHaveProperty("source");
    expect(PageResourceSchema.shape).not.toHaveProperty("source");
    const resource = ChoiceListResourceSchema.parse({
      kind: "choiceList",
      name: "D",
      source: mapping,
      choices: [{ value: 1, label: "One", source: mapping }],
    });
    expect(resource).toEqual({
      kind: "choiceList",
      name: "D",
      choices: [{ value: 1, label: "One" }],
    });
    expect(choiceListOutputs(resource)).toEqual({
      choices: [{ value: 1, label: "One" }],
    });
    expect(
      ChoiceListOutputsSchema.parse({
        choices: [{ value: 1, label: "One", source: mapping }],
      }),
    ).toEqual({ choices: [{ value: 1, label: "One" }] });
    expect(core.serializeProgramToHcl([resource])).not.toContain("source");
  });
  it.each([
    'metadata {\n name = "Study"\n source = {startLine = 1, endLine = 2}\n}',
    'page "P" {source = {startLine = 1, endLine = 2}}',
    'terminationReason "Stop" {source = {startLine = 1, endLine = 2}}',
    'oneOf "Q" {\n prompt = "Choose"\n choices = [{value = 1, label = "One", source = {startLine = 1, endLine = 2}}]\n}',
    'choiceList "D" { choices = [{value = 1, label = "One", source = {startLine = 1, endLine = 2}}] }',
    'compute "C" {\n type = "oneOf"\n choice {\n value = 1\n label = "One"\n when = true\n source = {startLine = 1, endLine = 2}\n }\n}',
  ])(
    "rejects a `source` mapping on resources and choices %#",
    async (source) => {
      const result = await core.compileHcl(source);
      expect(result.error).toContain("no questionnaire source mapping");
    },
  );
  it("preserves asset locations, source-named data and internal HCL source ranges", async () => {
    const source =
      'image "Logo" {\n source = {kind = "url", url = "https://example.com/logo.png"}\n}\ncompute "Data" {\n type = "array"\n expression = [{source = "supplier"}]\n}';
    const result = await core.compileHcl(source);
    expect(result.error).toBeUndefined();
    const p = core.ProgramSchema.parse(result.program);
    expect(p[0]).toMatchObject({
      source: { kind: "url", url: "https://example.com/logo.png" },
    });
    expect(p[1]).toMatchObject({ expression: '[{source: "supplier"}]' });
    const text = core.serializeProgramToHcl(p);
    expect(
      core.ProgramSchema.parse((await core.compileHcl(text)).program),
    ).toEqual(p);
    expect(
      core
        .scanProgramSource(source)[0]
        ?.attributes.find((a) => a.key === "source")?.keyRange.start,
    ).toEqual({ line: 1, character: 1 });
  });
});
