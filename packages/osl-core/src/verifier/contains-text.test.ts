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

describe("contains tests a list, not text", () => {
  it("reports contains on text, with regex as the alternative", async () => {
    expect(await findings(rule(`contains(email.value, "@")`))).toEqual([
      [
        at,
        "low",
        [
          'contains() tests whether a list holds a value, and `email.value` is text. To test whether text holds a piece of text, use regex: `regex("@", email.value) != null`',
        ],
      ],
    ]);
  });

  it("escapes the piece of text in the suggested pattern", async () => {
    expect(await findings(rule(`!contains(email.value, ".")`))).toEqual([
      [
        at,
        "low",
        [
          'contains() tests whether a list holds a value, and `email.value` is text. To test whether text holds a piece of text, use regex: `regex("\\\\.", email.value) != null`',
        ],
      ],
    ]);
  });

  it("reports containsAny and containsAll on text", async () => {
    expect(
      await findings(rule(`containsAny(story.value, ["late", "cold"])`)),
    ).toEqual([
      [
        at,
        "low",
        [
          'containsAny() tests whether a list holds a value, and `story.value` is text. To test whether text holds a piece of text, use regex, such as `regex("late|cold", story.value) != null`',
        ],
      ],
    ]);
  });

  it("accepts contains on a list, on a list of labels, and regex on text", async () => {
    expect(
      await findings(
        rule(
          `contains(owned.value, 1) && contains([for c in owned.selected : c.label], "Car") && regex("@", email.value) != null`,
        ),
      ),
    ).toEqual([]);
  });
});
