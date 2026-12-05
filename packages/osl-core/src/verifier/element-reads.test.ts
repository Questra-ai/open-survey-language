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

const questions = `radio "Q1" {
  prompt  = "Age band?"
  choices = [{ value = 1, label = "Under 18" }, { value = 2, label = "18 or over" }]
}
checkbox "Q2" {
  prompt  = "Which do you own?"
  choices = [{ value = 1, label = "Car" }, { value = 2, label = "Bike" }, { value = 3, label = "Boat" }]
}`;
const show = (when: string) => `display "after" {
  when    = ${when}
  content = "Thanks."
}`;
const answer = (name: string, kind: string) =>
  `"${name}" is a ${kind}, not its answer: write \`${name}.value\` to read the answer`;

describe("an element's name is not its answer", () => {
  it("reads an answer through .value", async () => {
    expect(
      await findings(
        `${questions}\n${show("Q1.value == 1 && contains(Q2.value, 3) && length(Q2.value) > 1")}`,
      ),
    ).toEqual([]);
  });

  it.each([
    ["Q1 == 1", [answer("Q1", "radio")]],
    ["contains(Q2, 3)", [answer("Q2", "checkbox")]],
    ["length(Q2) > 1", [answer("Q2", "checkbox")]],
    [
      "Q1 == 1 || contains(Q2, Q1)",
      [answer("Q1", "radio"), answer("Q2", "checkbox")],
    ],
  ])("rejects %s", async (when, reasons) => {
    expect(await findings(`${questions}\n${show(when)}`)).toEqual([
      ["program[2].when", "low", reasons],
    ]);
  });

  it("reads a var and a param through .value", async () => {
    const data = `param "panel" {
  type = "text"
}
var "adult" {
  expression = Q1.value == 2
}`;
    expect(
      await findings(
        `${questions}\n${data}\n${show('adult.value && panel.value == "a"')}`,
      ),
    ).toEqual([]);
    expect(
      await findings(`${questions}\n${data}\n${show('adult && panel == "a"')}`),
    ).toEqual([
      [
        "program[4].when",
        "low",
        [answer("adult", "var"), answer("panel", "param")],
      ],
    ]);
  });

  it("rejects an answer piped into content without .value", async () => {
    expect(
      await findings(`${questions}
display "echo" {
  content = "You picked \${Q1}."
}`),
    ).toEqual([["program[2].content", "low", [answer("Q1", "radio")]]]);
  });

  it("names the members of an element that has no value", async () => {
    expect(
      await findings(`custom "slider" {
  component = "acme/slider"
  prompt    = "Slide it."
  outputs   = { position = { type = "number" } }
}
choiceList "brands" {
  choices = [{ value = 1, label = "Acme" }]
}
${show("slider != null || length(brands) > 0")}`),
    ).toEqual([
      [
        "program[2].when",
        "low",
        [
          'custom "slider" has no value: read one of its members (`slider.answered`, `slider.presented`, `slider.elapsedSeconds`, `slider.position`)',
          'choiceList "brands" has no value: read one of its members (`brands.choices`)',
        ],
      ],
    ]);
  });

  it("takes a table whole only as the table argument of a table function", async () => {
    const table = `table "segments" {
  from    = file("segments.csv")
  columns = { code = "number", segment = "text" }
}`;
    expect(
      await findings(
        `${questions}\n${table}\n${show('lookup(segments, "code", Q1.value, "segment") == "young" && length(rows(segments)) > 0')}`,
      ),
    ).toEqual([]);
    expect(
      await findings(`${questions}\n${table}\n${show("length(segments) > 0")}`),
    ).toEqual([
      [
        "program[3].when",
        "low",
        [
          'table "segments" is read by the functions that take a table as their first argument (lookup, lookupRow, lookupRows, column, rows), such as `rows(segments)`',
        ],
      ],
    ]);
  });

  it("takes a loop whole as the list of its passes, and a pass's element through .value", async () => {
    const loop = `forEach "rounds" {
  over = [{ value = 1, label = "First" }, { value = 2, label = "Second" }]
  radio "rating" {
    prompt  = "Rate \${rounds.item.label}."
    choices = [{ value = 1, label = "Bad" }, { value = 2, label = "Good" }]
  }
}`;
    expect(
      await findings(
        `${loop}\n${show("length(rounds) > 1 && rounds[0].rating.value == 2 && length([for pass in rounds : pass if pass.rating.value == 2]) > 0")}`,
      ),
    ).toEqual([]);
    expect(
      await findings(
        `${loop}\n${show("rounds[0].rating == 2 || length([for pass in rounds : pass if pass.rating == 2]) > 0")}`,
      ),
    ).toEqual([
      [
        "program[1].when",
        "low",
        [answer("rounds[0].rating", "radio"), answer("pass.rating", "radio")],
      ],
    ]);
  });
});
