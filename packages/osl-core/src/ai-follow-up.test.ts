import { expect, it } from "vitest";
import {
  compileHcl,
  ProgramSchema,
  serializeProgramToHcl,
  verifyProgram,
} from "./index.ts";

const parse = async (source: string) =>
  ProgramSchema.parse((await compileHcl(source)).program);

it("keeps the presented wording, independent answer and piped objective through a round trip", async () => {
  const program = await parse(`
text "brand" { prompt = "Which brand?" }
number "score" { prompt = "How would you rate \${brand.value}?" }
page "detail" {
  aiFollowUp "reason" {
    question = score.prompt
    answer = "\${score.value} out of ten"
    objective = "Explore the experience with \${brand.value}."
    maxTurns = 2
    optional = true
    when = score.value < 5
  }
}
var "replies" { expression = reason.turns[*].answer }
`);
  expect(verifyProgram(program).triage).toEqual([]);
  expect(program[2]).toMatchObject({
    body: [
      {
        question: "score.prompt",
        maxTurns: 2,
        optional: true,
        when: "score.value < 5",
      },
    ],
  });
  expect(await parse(serializeProgramToHcl(program))).toEqual(program);
});

it.each(["0", "-1", "1.5"])("rejects a turn limit of %s", async (limit) => {
  const result = await compileHcl(`aiFollowUp "details" {
    question = "Why?"
    answer = "Price"
    maxTurns = ${limit}
  }`);
  expect(result.error).toBeUndefined();
  const parsed = ProgramSchema.safeParse(result.program);
  expect(parsed.error?.issues[0]?.path).toEqual([0, "maxTurns"]);
});

it.each(["question", "answer"])("requires %s", async (field) => {
  const other = field === "question" ? "answer" : "question";
  const result = await compileHcl(`aiFollowUp "details" { ${other} = "Text" }`);
  expect(result.error).toContain(`\`${field}\` is required`);
});
