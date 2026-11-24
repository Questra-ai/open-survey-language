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

const answers = `radio "visits" {
  prompt  = "How many times have you visited?"
  choices = [{ value = 1, label = "Once" }, { value = 6, label = "Six or more" }, { value = 98, label = "Not sure" }]
}
radio "region" {
  prompt  = "Which region do you live in?"
  choices = [{ value = "north", label = "North" }, { value = "south", label = "South" }]
}
number "age" {
  prompt = "How old are you?"
}
checkbox "owned" {
  prompt  = "Which do you own?"
  choices = [{ value = 1, label = "Car" }, { value = 2, label = "Bike" }]
}
text "email" {
  prompt = "Your email address?"
}`;
const shown = (when: string) => `${answers}
display "thanks" {
  content = "Thank you."
  when    = ${when}
}`;
const whenAt = "program[5].when";

describe("contains takes the list first and the value second", () => {
  it("reports one answer tested against a list of values", async () => {
    expect(await findings(shown(`contains(visits.value, [6, 98])`))).toEqual([
      [
        whenAt,
        "medium",
        [
          "contains() tests whether a list, its first argument, holds a value, its second, and `visits.value` is one value, not a list. To test whether it is one of the listed values, write `contains([6, 98], visits.value)`",
        ],
      ],
    ]);
  });

  it("reports a number answer and a number written first", async () => {
    expect(
      await findings(
        shown(`contains(age.value, [18, 19]) || contains(3, [1, 2, 3])`),
      ),
    ).toEqual([
      [
        whenAt,
        "medium",
        [
          "contains() tests whether a list, its first argument, holds a value, its second, and `age.value` is one value, not a list. To test whether it is one of the listed values, write `contains([18, 19], age.value)`",
          "contains() tests whether a list, its first argument, holds a value, its second, and `3` is one value, not a list. To test whether it is one of the listed values, write `contains([1, 2, 3], 3)`",
        ],
      ],
    ]);
  });

  it("reports text tested against a list of values, as contains on text", async () => {
    expect(
      await findings(shown(`contains(region.value, ["north", "south"])`)),
    ).toEqual([
      [
        whenAt,
        "low",
        [
          'contains() tests whether a list, its first argument, holds a value, its second, and `region.value` is text, not a list. To test whether it is one of the listed values, write `contains(["north", "south"], region.value)`',
        ],
      ],
    ]);
  });

  it("accepts a list of values first, a checkbox's answer first, and regex on text", async () => {
    expect(
      await findings(
        shown(
          `contains([6, 98], visits.value) || contains(["north"], region.value) || contains(owned.value, 1) || regex("@", email.value) != null`,
        ),
      ),
    ).toEqual([]);
  });

  it("reports contains on text with a single value only as contains on text", async () => {
    expect(await findings(shown(`contains(email.value, "@")`))).toEqual([
      [
        whenAt,
        "low",
        [
          'contains() tests whether a list holds a value, and `email.value` is text. To test whether text holds a piece of text, use regex: `regex("@", email.value) != null`',
        ],
      ],
    ]);
  });
});
