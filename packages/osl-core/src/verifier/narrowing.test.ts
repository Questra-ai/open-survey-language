import { describe, expect, it } from "vitest";
import { compileHcl } from "../index.ts";
import { ProgramSchema } from "../types.ts";
import { verifyProgram } from "../verifier.ts";
import {
  NARROWING_COMBINATION_LIMIT,
  NARROWING_STEP_LIMIT,
  NARROWING_SURVEY_STEP_LIMIT,
} from "./narrowing.ts";

/** Every routing-narrowing finding, as `[path, code, reason]`. */
async function narrowing(source: string) {
  const result = await compileHcl(source);
  expect(result.error).toBeUndefined();
  return verifyProgram(ProgramSchema.parse(result.program))
    .triage.filter((t) => t.code?.startsWith("condition-always-"))
    .map((t) => {
      expect(t.level).toBe("medium");
      return [t.path, t.code, t.reasons.join(" ")];
    });
}

/** Only the path and code of each finding. */
async function codes(source: string) {
  return (await narrowing(source)).map(([path, code]) => [path, code]);
}

const choices = (n: number) =>
  `[${Array.from({ length: n }, (_, i) => `{ value = ${i + 1}, label = "Option ${i + 1}" }`).join(", ")}]`;

const radio = (name: string, n: number, extra = "") =>
  `radio "${name}" {\n  prompt  = "${name}?"\n  choices = ${choices(n)}\n${extra}}\n`;

const display = (name: string, when?: string) =>
  `display "${name}" {\n  content = "${name}"\n${when ? `  when    = ${when}\n` : ""}}\n`;

const familiarity = `radio "Q8" {
  prompt  = "How familiar are you with annuities?"
  choices = [
    { value = 1, label = "Not at all familiar" },
    { value = 2, label = "Slightly familiar" },
    { value = 3, label = "Somewhat familiar" },
    { value = 4, label = "Very familiar" },
    { value = 5, label = "Extremely familiar" }
  ]
}
skip "Q8ToQ14" {
  when = Q8.value == 1
  to   = Q14
}
`;

describe("routing narrowing", () => {
  it("reports a when that a skip before it already guarantees", async () => {
    expect(
      await narrowing(`${familiarity}checkbox "Q9" {
  prompt  = "Which of these features have you heard of?"
  choices = [{ value = 1, label = "Guaranteed income" }, { value = 2, label = "Tax deferral" }]
  when    = contains([5, 4, 3, 2], Q8.value)
}
${display("Q14")}`),
    ).toEqual([
      [
        "program[2].when",
        "condition-always-true",
        "the `when` of `Q9` is true for everyone who reaches it, so it hides no one: `Q8ToQ14` skips everyone it would hide, and `Q8` is required and asked of everyone before here. Leave the `when` out, or check the routing before it.",
      ],
    ]);
  });

  it("needs the answer to be there: an optional or conditional question stays silent", async () => {
    const q9 = display("Q9", "contains([5, 4, 3, 2], Q8.value)");
    for (const asked of [
      familiarity.replace("choices = [", "optional = true\n  choices = ["),
      familiarity.replace(
        "choices = [",
        'when = session.locale == "en"\n  choices = [',
      ),
    ])
      expect(await narrowing(`${asked}${q9}${display("Q14")}`)).toEqual([]);
    // A comparison that holds for no answer too needs no answer.
    expect(
      await codes(
        `${familiarity.replace("choices = [", "optional = true\n  choices = [")}${display("Q9", "Q8.value != 1")}${display("Q14")}`,
      ),
    ).toEqual([["program[2].when", "condition-always-true"]]);
  });

  it("reports an element that a skip leaves no one to show", async () => {
    expect(
      await narrowing(
        `${familiarity}${display("Q9", "Q8.value == 1")}${display("Q14")}`,
      ),
    ).toEqual([
      [
        "program[2].when",
        "condition-always-false",
        "`Q9` is never shown: its `when` is false for everyone who reaches it: `Q8ToQ14` skips everyone it would show. Remove it, or fix its `when` or the routing before it.",
      ],
    ]);
  });

  it("reports a condition made true by an earlier terminate", async () => {
    expect(
      await narrowing(`${radio("S1", 3)}terminate "S1_out" {
  when = S1.value == 1
}
${display("adults", "S1.value == 2 || S1.value == 3")}`),
    ).toEqual([
      [
        "program[2].when",
        "condition-always-true",
        "the `when` of `adults` is true for everyone who reaches it, so it hides no one: `S1_out` ends the survey for everyone it would hide, and `S1` is required and asked of everyone before here. Leave the `when` out, or check the routing before it.",
      ],
    ]);
  });

  it("reports a condition made true by a choice that ends the survey", async () => {
    expect(
      await codes(`radio "consent" {
  prompt  = "Do you agree to take part?"
  choices = [{ value = 1, label = "Yes" }, { value = 2, label = "No", terminate = true }]
  optional = true
}
${display("thanks", "consent.value != 2")}`),
    ).toEqual([["program[1].when", "condition-always-true"]]);
  });

  it("judges a page's when, and an element's when under its page", async () => {
    expect(
      await narrowing(`${familiarity}page "P" {
  when = Q8.value > 1
  ${display("intro").replace(/\n/g, "\n  ")}
}
${radio("Q7", 2)}page "owners" {
  when = Q7.value == 1
  ${display("welcome", "Q7.value == 1").replace(/\n/g, "\n  ")}
}
${display("Q14")}`),
    ).toEqual([
      [
        "program[2].when",
        "condition-always-true",
        "the `when` of page `P` is true for everyone who reaches it, so it hides no one: `Q8ToQ14` skips everyone it would hide, and `Q8` is required and asked of everyone before here. Leave the `when` out, or check the routing before it.",
      ],
      [
        "program[4].body[0].when",
        "condition-always-true",
        "the `when` of `welcome` is true for everyone who reaches it, so it hides no one: it is inside page `owners`, whose `when` leaves out everyone it would hide. Leave the `when` out, or check the routing before it.",
      ],
    ]);
  });

  it("judges the elements of a page without facts about each other", async () => {
    expect(
      await narrowing(`page "P" {
  ${radio("Q1", 2).replace(/\n/g, "\n  ")}
  ${display("D", "Q1.answered").replace(/\n/g, "\n  ")}
}
${display("after", "Q1.answered")}`),
    ).toEqual([
      [
        "program[1].when",
        "condition-always-true",
        "the `when` of `after` is true for everyone who reaches it, so it hides no one: `Q1` is required and asked of everyone before here. Leave the `when` out, or check the routing before it.",
      ],
    ]);
  });

  it("judges a condition inside a loop, within one pass", async () => {
    expect(
      await codes(`${familiarity}forEach "rounds" {
  over = [1, 2]
  ${radio("R", 3).replace(/\n/g, "\n  ")}
  skip "low" {
    when = R.value == 1
    to   = why
  }
  ${display("thanks", "R.value != 1 && Q8.value != 1").replace(/\n/g, "\n  ")}
  text "why" {
    prompt = "Why?"
  }
}
${display("Q14")}`),
    ).toEqual([["program[2].body[2].when", "condition-always-true"]]);
  });

  it("starts each pass of a loop without facts about its own elements", async () => {
    expect(
      await narrowing(`forEach "rounds" {
  over = [1, 2]
  ${display("again", "R.value == 2").replace(/\n/g, "\n  ")}
  ${radio("R", 2).replace(/\n/g, "\n  ")}
  skip "low" {
    when = R.value == 1
    to   = done
  }
  ${display("done").replace(/\n/g, "\n  ")}
}`),
    ).toEqual([]);
  });

  it("stays silent on a condition that reads an earlier pass of its own loop", async () => {
    expect(
      await narrowing(`forEach "rounds" {
  over = [1, 2, 3]
  ${radio("R", 2).replace(/\n/g, "\n  ")}
  skip "low" {
    when = R.value == 1
    to   = done
  }
  ${display("same", "rounds.index > 0 && rounds[rounds.index - 1].R.value == 1").replace(/\n/g, "\n  ")}
  ${display("done").replace(/\n/g, "\n  ")}
}`),
    ).toEqual([]);
  });

  it("reports a skip or terminate whose when is decided where it stands", async () => {
    expect(
      await codes(`${familiarity}terminate "unfamiliar" {
  when = Q8.value == 1
}
skip "familiar" {
  when = Q8.value >= 2
  to   = Q14
}
${display("Q13")}${display("Q14")}`),
    ).toEqual([
      ["program[2].when", "condition-always-false"],
      ["program[3].when", "condition-always-true"],
    ]);
  });

  it("reports a validation rule the routing before it decides", async () => {
    expect(
      await codes(`${familiarity}checkbox "Q9" {
  prompt     = "Which have you heard of?"
  choices    = ${choices(2)}
  validation = [{ expression = Q8.value != 1, message = "Not for you." }]
}
${display("Q14")}`),
    ).toEqual([
      ["program[2].validation[0].expression", "condition-always-true"],
    ]);
  });

  it("stays silent on a skip that only partly covers the condition", async () => {
    expect(
      await narrowing(
        `${familiarity}${display("Q9", "Q8.value >= 3")}${display("Q14")}`,
      ),
    ).toEqual([]);
  });

  it("stays silent on a skip about a different question", async () => {
    expect(
      await narrowing(
        `${radio("Q7", 2)}${familiarity}${display("Q9", "Q7.value == 1")}${display("Q14")}`,
      ),
    ).toEqual([]);
  });

  it("stays silent on a condition about free text or a number", async () => {
    expect(
      await narrowing(`text "city" {
  prompt = "Where do you live?"
}
number "age" {
  prompt = "How old are you?"
}
skip "adults" {
  when = age.value >= 18 && city.value == "Paris"
  to   = end
}
${display("minors", 'age.value < 18 || city.value != "Paris"')}${display("end")}`),
    ).toEqual([]);
  });

  it("stays silent on a condition true only on some paths", async () => {
    expect(
      await narrowing(
        `${radio("Q7", 2)}${familiarity.replace(
          "skip",
          `skip "early" {
  when = Q7.value == 1
  to   = Q10
}
skip`,
        )}${display("Q9")}${display("Q10", "Q8.value != 1")}${display("Q14")}`,
      ),
    ).toEqual([]);
  });

  it("stays silent at a skip's destination, which those it skipped reach", async () => {
    expect(
      await narrowing(
        `${familiarity}${display("Q9")}${display("Q14", "Q8.value != 1")}`,
      ),
    ).toEqual([]);
  });

  it("stays silent on a skip written after the element", async () => {
    expect(
      await narrowing(`${familiarity}${display("Q9", "Q8.value != 2")}skip "later" {
  when = Q8.value == 2
  to   = Q14
}
${display("Q10")}${display("Q14")}`),
    ).toEqual([]);
  });

  it(`stays silent past ${NARROWING_COMBINATION_LIMIT} combinations of answers`, async () => {
    const survey = (n: number) => `checkbox "C" {
  prompt  = "Which?"
  choices = ${choices(n)}
}
skip "none" {
  when = !contains(C.value, 1)
  to   = end
}
${display("one", "contains(C.value, 1)")}${display("end")}`;
    // 2^11 pick lists and no answer: 2,049 combinations.
    expect(await codes(survey(11))).toEqual([
      ["program[2].when", "condition-always-true"],
    ]);
    // 2^12 pick lists and no answer: 4,097.
    expect(await codes(survey(12))).toEqual([]);
  });

  it(`stays silent past ${NARROWING_STEP_LIMIT} steps for one condition`, async () => {
    // A 1,000-choice radio and `k` terminates before a condition that needs
    // every one of them: 1,001 combinations, each evaluating the condition
    // and each fact, of 4 nodes apiece.
    const survey = (k: number) =>
      radio("A", 1000) +
      Array.from(
        { length: k },
        (_, i) => `terminate "t${i + 1}" {\n  when = A.value == ${i + 1}\n}\n`,
      ).join("") +
      display("rest", `A.value > ${k}`);
    // 60 terminates and A answered: 1,001 x 4 x 62 = 248,248 steps.
    expect(await codes(survey(60))).toEqual([
      ["program[61].when", "condition-always-true"],
    ]);
    // 70 would need 1,001 x 4 x 72 = 288,288.
    expect(await codes(survey(70))).toEqual([]);
  });

  it(`stays silent once the survey has used ${NARROWING_SURVEY_STEP_LIMIT} steps`, async () => {
    // Each terminate is judged against those before it, which spends the
    // survey's steps; the condition after them needs only the first.
    const survey = (k: number) =>
      radio("A", 1000) +
      Array.from(
        { length: k },
        (_, i) => `terminate "t${i + 1}" {\n  when = A.value == ${i + 1}\n}\n`,
      ).join("") +
      display("rest", "A.value != 1");
    expect(await codes(survey(30))).toEqual([
      ["program[31].when", "condition-always-true"],
    ]);
    expect(await codes(survey(200))).toEqual([]);
  });

  it("decides grid rows, booleans and answered", async () => {
    expect(
      await codes(`radioGrid "taste" {
  prompt  = "Rate each."
  rows    = [{ value = "sweet", label = "Sweet" }, { value = "sour", label = "Sour" }]
  columns = [{ value = 1, label = "Poor" }, { value = 2, label = "Good" }]
}
radio "again" {
  prompt  = "Again?"
  choices = [{ value = true, label = "Yes" }, { value = false, label = "No" }]
}
terminate "poor" {
  when = taste.value["sweet"] == 1 || again.value == false
}
${display("good", 'taste.value["sweet"] == 2 && again.value && taste.answered')}`),
    ).toEqual([["program[3].when", "condition-always-true"]]);
  });

  it("does not model a question set otherwise than by its respondent", async () => {
    for (const field of [
      "default = 2",
      "disabled = true",
      'autoSet = { when = session.locale == "fr", value = 2 }',
    ])
      expect(
        await narrowing(
          `${familiarity.replace("choices = [", `${field}\n  choices = [`)}${display("Q9", "Q8.value != 1")}${display("Q14")}`,
        ),
        field,
      ).toEqual([]);
  });

  it("leaves literal and routing-free conditions to the other checks", async () => {
    expect(
      await narrowing(
        `${radio("Q1", 2)}${display("D1", "Q1.value != 9")}${display("D2", "true")}`,
      ),
    ).toEqual([]);
  });
});
