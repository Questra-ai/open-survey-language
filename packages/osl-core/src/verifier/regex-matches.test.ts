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
text "story" {
  prompt = "Tell us about your last visit."
}
checkbox "owned" {
  prompt   = "Which do you own?"
  choices  = [{ value = 1, label = "Car" }, { value = 2, label = "Bike" }]
  optional = true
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
      await findings(
        rule(`length(regex("[^ \\t\\n\\r]+", story.value)) >= 10`),
      ),
    ).toEqual([
      [
        at,
        "low",
        [
          'length() takes a list as its first argument; `regex("[^ \\t\\n\\r]+", story.value)` is text. regex() returns one match, the first, as text (or null): it does not count matches. regexall() returns every match: `length(regexall("[^ \\t\\n\\r]+", story.value))`',
        ],
      ],
    ]);
  });

  it("reports a loop over what regex returns", async () => {
    expect(
      await findings(
        rule(`length([for w in regex("[^ \\t\\n\\r]+", story.value) : w]) > 2`),
      ),
    ).toEqual([
      [
        at,
        "low",
        [
          'a `for` reads a list or a record; `regex("[^ \\t\\n\\r]+", story.value)` is text. regex() returns one match, the first, as text (or null): it does not count matches. regexall() returns every match: `regexall("[^ \\t\\n\\r]+", story.value)`',
        ],
      ],
    ]);
  });

  it("reports what regex returns when a var holds it", async () => {
    expect(
      await findings(`${questions}
var "words" {
  expression = regex("[^ \\t\\n\\r]+", story.value)
}
var "wordCount" {
  expression = length(words.value)
}`),
    ).toEqual([
      [
        "program[4].expression",
        "low",
        [
          "length() takes a list as its first argument; `words.value` is text. To count the matches of a pattern in text, use regexall: `length(regexall(pattern, text))`",
        ],
      ],
    ]);
  });

  it("accepts length of what regexall returns", async () => {
    expect(
      await findings(
        rule(`length(regexall("[^ \\t\\n\\r]+", story.value)) >= 10`),
      ),
    ).toEqual([]);
  });
});

describe("text is not true or false", () => {
  it("warns about what regex returns used as a condition, with the test to write", async () => {
    for (const [expression, written] of [
      ['!regex("@", email.value)', 'regex("@", email.value) == null'],
      [
        'regex("@", email.value) && owned.answered',
        'regex("@", email.value) != null',
      ],
      [
        '(owned.answered || regex("@", email.value)) && email.answered',
        'regex("@", email.value) != null',
      ],
      [
        'regex("@", email.value) ? true : false',
        'regex("@", email.value) != null',
      ],
    ])
      expect(await findings(rule(expression)), expression).toEqual([
        [
          at,
          "medium",
          [
            `\`regex("@", email.value)\` is a match, text or null, not true or false, and an empty match may read as false: test it with \`${written}\``,
          ],
        ],
      ]);
  });

  it("warns about text as the last operand when the whole is a condition", async () => {
    for (const expression of [
      'email.answered && regex("@", email.value)',
      'email.answered || regex("@", email.value)',
    ])
      expect(await findings(rule(expression)), expression).toEqual([
        [
          at,
          "medium",
          [
            '`regex("@", email.value)` is a match, text or null, not true or false, and an empty match may read as false: test it with `regex("@", email.value) != null`',
          ],
        ],
      ]);
    expect(
      await findings(`${questions}
text "city" {
  prompt = "Your city?"
  when   = email.answered && regex("@", email.value)
}`),
    ).toEqual([
      [
        "program[3].when",
        "medium",
        [
          '`regex("@", email.value)` is a match, text or null, not true or false, and an empty match may read as false: test it with `regex("@", email.value) != null`',
        ],
      ],
    ]);
  });

  it("warns about text as the filter of a for", async () => {
    expect(
      await findings(
        rule(
          `length([for w in regexall("[^ \\t\\n\\r]+", story.value) : w if regex("a", w)]) > 2`,
        ),
      ),
    ).toEqual([
      [
        at,
        "medium",
        [
          '`regex("a", w)` is a match, text or null, not true or false, and an empty match may read as false: test it with `regex("a", w) != null`',
        ],
      ],
    ]);
  });

  it("warns about other text used as a condition", async () => {
    expect(await findings(rule(`!email.value`))).toEqual([
      [
        at,
        "medium",
        [
          "`email.value` is text, not true or false, and hosts differ on which text reads as true: compare it, such as `email.value == null`",
        ],
      ],
    ]);
  });

  it("accepts a comparison, a negated comparison and true-or-false operands", async () => {
    expect(
      await findings(
        rule(
          `regex("@", email.value) != null && !(regex("x", story.value) == null) && !contains(owned.value, 1) && (owned.answered || email.answered ? true : false)`,
        ),
      ),
    ).toEqual([]);
  });

  it("accepts a guarded comparison as a condition and a for filter that compares", async () => {
    expect(
      await findings(
        rule(
          `email.answered && regex("@", email.value) != null && length([for w in regexall("[^ \\t\\n\\r]+", story.value) : w if regex("a", w) != null]) > 0`,
        ),
      ),
    ).toEqual([]);
  });

  it("accepts text as the value a slot pipes after a guard", async () => {
    expect(
      await findings(`${questions}
display "echo" {
  content = "You wrote: \${email.answered && email.value}"
}`),
    ).toEqual([]);
  });
});
