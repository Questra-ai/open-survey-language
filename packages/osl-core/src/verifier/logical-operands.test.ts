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
  prompt   = "Your email address?"
  optional = true
}
number "visits" {
  prompt   = "How many visits?"
  optional = true
}
checkbox "owned" {
  prompt   = "Which do you own?"
  choices  = [{ value = 1, label = "Car" }, { value = 2, label = "Bike" }]
  optional = true
}
radio "agree" {
  prompt   = "Do you agree?"
  choices  = [{ value = true, label = "Yes" }, { value = false, label = "No" }]
  optional = true
}`;
const rule = (expression: string) => `${questions}
text "followUp" {
  prompt     = "Anything else?"
  validation = [{ expression = ${expression}, message = "Please check your answer." }]
}`;
const at = "program[4].validation[0].expression";

/** An operand of each known type, its words and its explicit test. */
const operands = [
  ["visits.value", "a number", "visits.value != 0", "visits.value == 0"],
  ["email.value", "text", "email.value != null", "email.value == null"],
  [
    "owned.value",
    "a list",
    "length(owned.value) > 0",
    "length(owned.value) == 0",
  ],
  [
    "agree.value",
    "true, false or null",
    "agree.value == true",
    "agree.value != true",
  ],
] as const;

describe("&&, || and ! take true or false", () => {
  for (const op of ["&&", "||"] as const)
    it(`reports an operand of ${op} that is not true or false`, async () => {
      for (const [operand, words, test] of operands)
        expect(
          await findings(rule(`${operand} ${op} owned.answered`)),
          operand,
        ).toEqual([
          [
            at,
            "low",
            [
              `\`${op}\` takes true or false; \`${operand}\` is ${words}. Compare it: \`${test}\``,
            ],
          ],
        ]);
    });

  it("reports the operand of ! with the test that stands for it", async () => {
    for (const [operand, words, , negated] of operands)
      expect(await findings(rule(`!${operand}`)), operand).toEqual([
        [
          at,
          "low",
          [
            `\`!\` takes true or false; \`${operand}\` is ${words}. Write \`!${operand}\` as \`${negated}\``,
          ],
        ],
      ]);
  });

  it("accepts true or false and leaves unknown types unreported", async () => {
    expect(
      await findings(`${rule(
        `(agree.value == true && !(visits.value > 3) || contains(owned.value, 1) && regex("@", email.value) != null || length(owned.value) == 0) && (file("codes.json").json.open && !file("codes.json").json.closed || agree.value)`,
      )}
var "both" {
  expression = owned.answered && !email.answered
}
var "either" {
  type       = "boolean"
  expression = both.value || agree.value == false
}`),
    ).toEqual([
      [
        at,
        "low",
        [
          "`||` takes true or false; `agree.value` is true, false or null. Compare it: `agree.value == true`",
        ],
      ],
    ]);
  });
});

describe("the test of a conditional and the if of a for take true or false", () => {
  it("reports the test of a conditional", async () => {
    expect(await findings(rule(`(visits.value ? 1 : 2) > 1`))).toEqual([
      [
        at,
        "low",
        [
          "the test of a conditional takes true or false; `visits.value` is a number. Compare it: `visits.value != 0`",
        ],
      ],
    ]);
  });

  it("reports the if of a for", async () => {
    expect(
      await findings(rule(`length([for c in owned.value : c if c]) > 0`)),
    ).toEqual([
      [
        at,
        "low",
        [
          "the `if` of a `for` takes true or false; `c` is a number. Compare it: `c != 0`",
        ],
      ],
    ]);
  });
});

describe("a condition field takes true or false", () => {
  it("reports a when of text, or of true, false or null", async () => {
    expect(
      await findings(`${questions}
text "city" {
  prompt = "Your city?"
  when   = email.value
}
text "why" {
  prompt = "Why?"
  when   = agree.value
}`),
    ).toEqual([
      [
        "program[4].when",
        "low",
        [
          "this field takes true or false; `email.value` is text. Compare it: `email.value != null`",
        ],
      ],
      [
        "program[5].when",
        "low",
        [
          "this field takes true or false; `agree.value` is true, false or null. Compare it: `agree.value == true`",
        ],
      ],
    ]);
  });

  it("reports the operands of && in a when once, not the whole as well", async () => {
    expect(
      await findings(`${questions}
text "city" {
  prompt = "Your city?"
  when   = email.answered && email.value
}`),
    ).toEqual([
      [
        "program[4].when",
        "low",
        [
          "`&&` takes true or false; `email.value` is text. Compare it: `email.value != null`; or, to choose a value, write a conditional: `email.answered ? email.value : null`",
        ],
      ],
    ]);
  });
});

describe("a value is chosen with a conditional", () => {
  it("reports && and || that choose a value in a slot, and accepts the conditional", async () => {
    expect(
      await findings(`${questions}
display "echo" {
  content = "You wrote \${email.answered && email.value} after \${visits.value || 0} visits."
}
display "chosen" {
  content = "You wrote \${email.answered ? email.value : ""} after \${visits.value != null ? visits.value : 0} visits."
}`),
    ).toEqual([
      [
        "program[4].content",
        "low",
        [
          '`&&` takes true or false; `email.value` is text. To choose a value, write a conditional: `email.answered ? email.value : ""`',
          "`||` takes true or false; `visits.value` is a number. To choose a value, write a conditional: `visits.value != null ? visits.value : 0`",
        ],
      ],
    ]);
  });

  it("reports the test of a conditional in a slot", async () => {
    expect(
      await findings(`${questions}
display "echo" {
  content = "You \${email.value ? "wrote" : "did not write"} to us."
}`),
    ).toEqual([
      [
        "program[4].content",
        "low",
        [
          "the test of a conditional takes true or false; `email.value` is text. Compare it: `email.value != null`",
        ],
      ],
    ]);
  });

  it("reports || that chooses a list once, without a second error on the call", async () => {
    expect(
      await findings(
        rule(
          `contains(owned.value || [], 1) || length([for c in (owned.selected || []) : c.label]) > 0`,
        ),
      ),
    ).toEqual([
      [
        at,
        "low",
        [
          "`||` takes true or false; `owned.value` is a list. To choose a value, write a conditional: `owned.value != null ? owned.value : []`",
          "`||` takes true or false; `owned.selected` is a list. To choose a value, write a conditional: `owned.selected != null ? owned.selected : []`",
        ],
      ],
    ]);
  });
});
