import { describe, expect, it } from "vitest";
import { compileHcl } from "../index.ts";
import { ProgramSchema } from "../types.ts";
import { verifyProgram } from "../verifier.ts";

/** Every finding, as `[path, level, reasons]`. */
async function findings(source: string) {
  const result = await compileHcl(source);
  expect(result.error).toBeUndefined();
  return verifyProgram(ProgramSchema.parse(result.program)).triage.map((t) => [
    t.path,
    t.level,
    t.reasons,
  ]);
}

const questions = `text "email" {
  prompt = "Your email address?"
}
text "story" {
  prompt = "Tell us about your last visit."
}
checkbox "owned" {
  prompt  = "Which do you own?"
  choices = [{ value = 1, label = "Car" }, { value = 2, label = "Bike" }]
}`;
const rule = (expression: string) => `${questions}
text "followUp" {
  prompt     = "Anything else?"
  validation = [{ expression = ${expression}, message = "Please check your answer." }]
}`;
const at = "program[3].validation[0].expression";

describe("regex returns one match; regexall returns every match", () => {
  it("reports length of what regex returns, with regexall as the alternative", async () => {
    expect(
      await findings(rule(`length(regex("[^ ]+", story.value)) >= 10`)),
    ).toEqual([
      [
        at,
        "low",
        [
          'length() takes a list, but regex() returns one match, the first, as text (or null): it does not count matches. regexall() returns every match: `length(regexall("[^ ]+", story.value))`',
        ],
      ],
    ]);
  });

  it("reports a loop over what regex returns", async () => {
    expect(
      await findings(
        rule(`length([for w in regex("[^ ]+", story.value) : w]) > 2`),
      ),
    ).toEqual([
      [
        at,
        "low",
        [
          'a `for` reads a list, but regex() returns one match, the first, as text (or null): it does not count matches. regexall() returns every match: `regexall("[^ ]+", story.value)`',
        ],
      ],
    ]);
  });

  it("reports what regex returns when a var holds it", async () => {
    expect(
      await findings(`${questions}
var "words" {
  expression = regex("[^ ]+", story.value)
}
var "wordCount" {
  expression = length(words.value)
}`),
    ).toEqual([
      [
        "program[4].expression",
        "low",
        [
          "length() takes a list, and `words.value` is text. To count the matches of a pattern in text, use regexall: `length(regexall(pattern, text))`",
        ],
      ],
    ]);
  });

  it("accepts length of what regexall returns", async () => {
    expect(
      await findings(rule(`length(regexall("[^ ]+", story.value)) >= 10`)),
    ).toEqual([]);
  });
});
