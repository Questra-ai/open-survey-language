import { describe, expect, it } from "vitest";
import {
  compileHcl,
  ProgramSchema,
  serializeProgramToHcl,
  verifyProgram,
} from "./index.ts";

const nested = `oneOf "Audience" {
  prompt = "Which route?"
  choices = [{ value = "member", label = "Member" }]
}
group "MemberRoute" {
  when = Audience.value == "member"
  group "Concepts" {
    randomize = "rotate"
    separator = "segment"
    group "FirstConcept" {
      present "IntroA" { content = "<p>Concept A</p>" }
      group "RatingsA" {
        randomize = "flip"
        separator = "segment"
        scalar "AppealA" { scalar = "integer" }
        scalar "RelevanceA" { scalar = "integer" }
      }
    }
    group "SecondConcept" {
      present "IntroB" { content = "<p>Concept B</p>" }
      scalar "AppealB" { scalar = "integer" }
    }
  }
}
compute "Summary" {
  type = "number"
  expression = AppealA.value + RelevanceA.value
}`;

async function parse(hcl: string) {
  const result = await compileHcl(hcl);
  expect(result.error).toBeUndefined();
  return ProgramSchema.parse(result.program);
}

describe("composition structure", () => {
  it("round-trips nested rotation units, shared route gates and stable question names", async () => {
    const program = await parse(nested);
    expect(
      verifyProgram(program, { undeclaredIdentifierLevel: "low" }).lowCount,
    ).toBe(0);
    expect(await parse(serializeProgramToHcl(program))).toEqual(program);
    const route = program[1];
    expect(route?.kind).toBe("group");
    if (route?.kind !== "group") throw new Error("Missing route");
    expect(route.when).toBe('Audience.value == "member"');
    const concepts = route.body[0];
    if (concepts?.kind !== "group") throw new Error("Missing concepts");
    expect(concepts.randomize).toBe("rotate");
    expect(concepts.body.map((r) => r.name)).toEqual([
      "FirstConcept",
      "SecondConcept",
    ]);
    const first = concepts.body[0];
    if (first?.kind !== "group") throw new Error("Missing concept");
    expect(first.body.map((r) => r.name)).toEqual(["IntroA", "RatingsA"]);
    expect(first.body[1]).toMatchObject({
      randomize: "flip",
      separator: "segment",
    });
  });

  it("still verifies expressions within deeply nested groups", async () => {
    const program = await parse(
      nested.replace(
        'scalar "AppealA" { scalar = "integer" }',
        'scalar "AppealA" {\nscalar = "integer"\nwhen = Missing.value == 1\n}',
      ),
    );
    expect(
      verifyProgram(program, { undeclaredIdentifierLevel: "low" }).lowCount,
    ).toBeGreaterThan(0);
  });

  it("round-trips visible headings separately from group identifiers through a shared list", async () => {
    const program = await parse(`choiceList "Services" {
      choices = [
        { value = 10, label = "Telephone", group = "support", groupLabel = "<strong>Customer support & advice</strong>" },
        { value = 30, label = "Web chat", group = "support", groupLabel = "<strong>Customer support & advice</strong>" },
        { value = 50, label = "Other", group = "other" }
      ]
    }
    manyOf "Used" {
      prompt = "Which services?"
      choices = { kind = "fromList", listName = "Services" }
    }`);
    expect(verifyProgram(program).lowCount).toBe(0);
    expect(await parse(serializeProgramToHcl(program))).toEqual(program);
    expect(program[0]).toMatchObject({
      choices: [
        {
          group: "support",
          groupLabel: "<strong>Customer support & advice</strong>",
        },
        {
          group: "support",
          groupLabel: "<strong>Customer support & advice</strong>",
        },
        { group: "other" },
      ],
    });
  });

  it.each([
    '{ value = 1, label = "A", groupLabel = "Heading" }',
    '{ value = 1, label = "A", group = "g", groupLabel = "Heading A" }, { value = 2, label = "B", group = "g", groupLabel = "Heading B" }',
  ])("rejects missing group IDs or inconsistent headings", async (choices) => {
    const program = await parse(
      `manyOf "Q" {\n prompt = "Choose"\n choices = [${choices}]\n }`,
    );
    expect(verifyProgram(program).lowCount).toBeGreaterThan(0);
  });
});
