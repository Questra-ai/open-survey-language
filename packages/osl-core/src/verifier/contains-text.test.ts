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

describe("membership of a list of records with numeric codes", () => {
  const probe = (from: string, test: string) => `pick "Paint" {
  from = ${from}
}
quota "Stock" {
  cell "blue" {
    when = contains(${test})
    limit = 3
  }
}`;
  const colors =
    '[{ value = 1, label = "Blue" }, { value = 2, label = "Red" }]';

  it("warns when a number is compared to whole records after filtering", async () => {
    expect(
      await findings(
        probe(`[for c in ${colors} : c if c.value > 0]`, "Paint.value, 2"),
      ),
    ).toEqual([
      [
        "program[1].cells[0].when",
        "medium",
        [
          "`Paint.value` holds records and `2` is a number. To compare their numeric codes, use `contains([for item in Paint.value : item.value], 2)`.",
        ],
      ],
    ]);
  });

  it("allows projections, numeric pools, whole records and lists that may contain numbers", async () => {
    for (const [from, test] of [
      [colors, "[for c in Paint.value : c.value], 2"],
      ["[for c in " + colors + " : c.value]", "Paint.value, 2"],
      [colors, "Paint.value, Paint.value[0]"],
      ["[for n in [1, 2] : n == 1 ? {value = n} : n]", "Paint.value, 2"],
    ] as const)
      expect(await findings(probe(from, test))).toEqual([]);
  });
});

describe("a membership test on text is a type error, with regex as a hint", () => {
  it("reports contains on text, with regex as the alternative", async () => {
    expect(await findings(rule(`contains(email.value, "@")`))).toEqual([
      [
        at,
        "low",
        [
          'contains() takes a list as its first argument; `email.value` is text. To test whether text holds a piece of text, use regex: `regex("@", email.value) != null`',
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
          'contains() takes a list as its first argument; `email.value` is text. To test whether text holds a piece of text, use regex: `regex("\\\\.", email.value) != null`',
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
          'containsAny() takes a list as its first argument; `story.value` is text. To test whether text holds a piece of text, use regex, such as `regex("late|cold", story.value) != null`',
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
}
var "adult" {
  expression = age.value >= 18
}
var "pairs" {
  expression = [[1, 2], [3, 4]]
}`;
const shown = (when: string) => `${answers}
display "thanks" {
  content = "Thank you."
  when    = ${when}
}`;
const whenAt = "program[7].when";

describe("a list parameter given a known value that is not a list is an error", () => {
  it("reports one value first in contains, with the reversed call as a hint", async () => {
    expect(await findings(shown(`contains(visits.value, [6, 98])`))).toEqual([
      [
        whenAt,
        "low",
        [
          "contains() takes a list as its first argument; `visits.value` is a number. To test whether `visits.value` is one of the listed values: `contains([6, 98], visits.value)`",
        ],
      ],
    ]);
  });

  it("reports a number first in containsAny and containsAll", async () => {
    expect(
      await findings(
        shown(
          `containsAny(visits.value, [6, 98]) || containsAll(age.value, [18, 19])`,
        ),
      ),
    ).toEqual([
      [
        whenAt,
        "low",
        [
          "containsAny() takes a list as its first argument; `visits.value` is a number",
          "containsAll() takes a list as its first argument; `age.value` is a number",
        ],
      ],
    ]);
  });

  it("reports true or false first, and a number literal first", async () => {
    expect(
      await findings(
        shown(`contains(adult.value, [true]) || contains(3, [1, 2, 3])`),
      ),
    ).toEqual([
      [
        whenAt,
        "low",
        [
          "contains() takes a list as its first argument; `adult.value` is true or false. To test whether `adult.value` is one of the listed values: `contains([true], adult.value)`",
          "contains() takes a list as its first argument; `3` is a number. To test whether `3` is one of the listed values: `contains([1, 2, 3], 3)`",
        ],
      ],
    ]);
  });

  it("reports text first, with the reversed call as a hint when the list holds text", async () => {
    expect(
      await findings(shown(`contains(region.value, ["north", "south"])`)),
    ).toEqual([
      [
        whenAt,
        "low",
        [
          'contains() takes a list as its first argument; `region.value` is text. To test whether `region.value` is one of the listed values: `contains(["north", "south"], region.value)`',
        ],
      ],
    ]);
  });

  it("reports one value as the second argument of containsAny", async () => {
    expect(await findings(shown(`containsAny(owned.value, 1)`))).toEqual([
      [
        whenAt,
        "low",
        [
          "containsAny() takes a list as its second argument; `1` is a number. To test whether `owned.value` holds one value: `contains(owned.value, 1)`",
        ],
      ],
    ]);
  });

  it("reports length of a number and a for over a number", async () => {
    expect(
      await findings(
        shown(`length(3) > 0 || length([for v in visits.value : v]) > 0`),
      ),
    ).toEqual([
      [
        whenAt,
        "low",
        [
          "length() takes a list as its first argument; `3` is a number",
          "a `for` reads a list or a record; `visits.value` is a number",
        ],
      ],
    ]);
  });

  it("accepts lists as lists, one value as the value, and regex on text", async () => {
    expect(
      await findings(
        shown(
          `contains([6, 98], visits.value) || contains(["north"], region.value) || contains(owned.value, 1) || containsAny(owned.value, [1, 2]) || containsAll(owned.value, [1]) || length(owned.value) > 1 || regex("@", email.value) != null`,
        ),
      ),
    ).toEqual([]);
  });

  it("reports contains on text with one piece of text, with regex as the hint", async () => {
    expect(await findings(shown(`contains(email.value, "@")`))).toEqual([
      [
        whenAt,
        "low",
        [
          'contains() takes a list as its first argument; `email.value` is text. To test whether text holds a piece of text, use regex: `regex("@", email.value) != null`',
        ],
      ],
    ]);
  });
});

describe("a parameter that is one item of a list", () => {
  it("reports a list where one value belongs", async () => {
    expect(await findings(shown(`contains(owned.value, [1, 2])`))).toEqual([
      [
        whenAt,
        "low",
        [
          "contains() takes one item of its first argument, `owned.value`, as its second argument; `[1, 2]` is a list. To test for several values at once, use containsAny or containsAll",
        ],
      ],
    ]);
  });

  it("accepts a list as the value when the list holds lists", async () => {
    expect(await findings(shown(`contains(pairs.value, [1, 2])`))).toEqual([]);
  });
});

describe("a value of unknown type is not reported", () => {
  it("accepts values whose type is unknown", async () => {
    expect(
      await findings(
        shown(
          `contains(file("codes.json").json, [1, 2]) || length(file("codes.json").json) > 0 || contains(file("codes.json").json, 3)`,
        ),
      ),
    ).toEqual([]);
  });
});

describe("the types of results that the checks read", () => {
  it("reads top, except and shuffle as lists whatever their argument", async () => {
    expect(
      await findings(
        shown(
          `length(top(age.value, 2)) > 0 || length(except(visits.value, 9)) > 0`,
        ),
      ),
    ).toEqual([
      [
        whenAt,
        "low",
        [
          "top() takes a list as its first argument; `age.value` is a number",
          "except() takes a list as its first argument; `visits.value` is a number",
        ],
      ],
    ]);
  });
});

describe("a parameter that is a list or a number", () => {
  it("reports sum, min and max given another known type", async () => {
    expect(
      await findings(
        shown(
          `sum(email.value) > 0 || max(true) > 0 || min(1, 2, age.value, owned.value) > 0`,
        ),
      ),
    ).toEqual([
      [
        whenAt,
        "low",
        [
          "sum() takes a list or a number as its first argument; `email.value` is text",
          "max() takes a list or a number as its first argument; `true` is true or false",
        ],
      ],
    ]);
  });

  it("accepts one item as any argument of concat", async () => {
    expect(
      await findings(shown(`length(concat(visits.value, [3])) > 1`)),
    ).toEqual([]);
  });
});
