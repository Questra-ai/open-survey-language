import { describe, expect, it } from "vitest";
import {
  compileHcl,
  ProgramSchema,
  serializeProgramToHcl,
  verifyProgram,
} from "./index.ts";

const nested = `radio "Audience" {
  prompt = "Which route?"
  choices = [{ value = "member", label = "Member" }]
}
group "MemberRoute" {
  when = Audience.value == "member"
  group "Concepts" {
    randomize = "rotate"
    group "FirstConcept" {
      display "IntroA" { content = "Concept A" }
      group "RatingsA" {
        randomize = "flip"
        number "AppealA" {
          prompt  = "AppealA"
          integer = true
        }
        number "RelevanceA" {
          prompt  = "RelevanceA"
          integer = true
        }
      }
    }
    group "SecondConcept" {
      display "IntroB" { content = "Concept B" }
      number "AppealB" {
        prompt  = "AppealB"
        integer = true
      }
    }
  }
}
var "Summary" {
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
    expect(first.body[1]).toMatchObject({ randomize: "flip" });
  });

  it("still verifies expressions within deeply nested groups", async () => {
    const program = await parse(
      nested.replace(
        'prompt  = "AppealA"\n',
        'prompt  = "AppealA"\n          when    = Missing.value == 1\n',
      ),
    );
    expect(
      verifyProgram(program, { undeclaredIdentifierLevel: "low" }).lowCount,
    ).toBeGreaterThan(0);
  });

  it("round-trips choice groups through a shared list", async () => {
    const program = await parse(`outcome "Out" { disposition = "screenOut" }
    choiceList "Services" {
      choices = [
        {
          key = "support"
          label = "**Customer support & advice**"
          order = "shuffle"
          choices = [
            { value = 10, label = "Telephone" },
            { value = 30, label = "Web chat", locked = true }
          ]
        },
        { value = 50, label = "Other", terminate = { outcome = Out } }
      ]
    }
    checkbox "Used" {
      prompt = "Which services?"
      choices = Services.choices
    }`);
    expect(verifyProgram(program).lowCount).toBe(0);
    expect(await parse(serializeProgramToHcl(program))).toEqual(program);
    expect(program[1]).toMatchObject({
      choices: [
        {
          key: "support",
          label: "**Customer support & advice**",
          order: "shuffle",
          choices: [{ value: 10 }, { value: 30, locked: true }],
        },
        { value: 50, terminate: { outcome: "Out" } },
      ],
    });
  });

  it("rejects a blank group heading", async () => {
    const program = await parse(
      `checkbox "Q" {\n prompt = "Choose"\n choices = [{ key = "g", label = " ", choices = [{ value = 1, label = "A" }] }]\n }`,
    );
    expect(
      verifyProgram(program).triage.map((finding) => finding.reasons),
    ).toContainEqual(['choice group "g" label is empty']);
  });

  it.each([
    [
      '{ key = "g", label = "A", choices = [{ value = 1, label = "One" }] }, { key = "g", label = "B", choices = [{ value = 2, label = "Two" }] }',
      "checkbox group keys must be unique",
    ],
    [
      '{ key = "g", label = "A", choices = [{ value = 1, label = "One" }] }, { value = 1, label = "Again" }',
      "checkbox choice values must be unique by type and value",
    ],
  ])(
    "rejects duplicate keys and values across groups",
    async (choices, message) => {
      const result = await compileHcl(
        `checkbox "Q" {\n prompt = "Choose"\n choices = [${choices}]\n }`,
      );
      expect(result.error).toBeUndefined();
      const parsed = ProgramSchema.safeParse(result.program);
      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues.map((issue) => issue.message)).toContain(
        message,
      );
    },
  );
});
