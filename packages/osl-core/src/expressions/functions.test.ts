import { describe, expect, it } from "vitest";
import {
  compileHcl,
  ProgramSchema,
  verifyProgram,
  type Program,
} from "../index.ts";
import { buildResourceScopes } from "../resources/scopes.ts";
import { resourceTypeEnvironment } from "./type-environment.ts";
import { formatValueType, inferExpressionType } from "./value-types.ts";

async function program(source: string): Promise<Program> {
  const result = await compileHcl(source);
  expect(result.error).toBeUndefined();
  return ProgramSchema.parse(result.program);
}
const findings = (p: Program) =>
  verifyProgram(p).triage.map((entry) => ({
    path: entry.path,
    level: entry.level,
    reasons: entry.reasons,
  }));
const typeOf = (p: Program, expression: string, path = "program[0]") => {
  const index = buildResourceScopes(p);
  return formatValueType(
    inferExpressionType(
      expression,
      resourceTypeEnvironment(index, index.byPath.get(path)!),
    ),
  );
};

const questions = `checkbox "brands" {
  prompt = "Which brands have you bought?"
  choices = [
    { value = 1, label = "Acme" },
    { value = 2, label = "Bolt" },
    { value = 3, label = "Cask" },
  ]
}
date "born" {
  prompt = "When were you born?"
  max = today()
}
text "city" {
  prompt = "Where do you live?"
}
number "share" {
  prompt = "What share of your budget?"
}
`;

describe("expression functions", () => {
  it("accepts every function with its arguments", async () => {
    const p = await program(`${questions}
display "summary" {
  content = "You bought \${formatList([for c in brands.selected : c.label], "and")}. Code \${join(brands.value, "|")}. \${round(share.value * 100, 1)}% in \${trim(city.value)}."
}
var "adult" {
  expression = dateDiff(born.value, today(), "years") >= 18
}
var "anyKnown" {
  expression = containsAny(brands.value, [1, 2]) || containsAll(brands.value, [2, 3])
}
var "born90s" {
  expression = year(born.value) >= 1990 && month() >= 1 && day(today()) >= 1
}
var "postcode" {
  expression = regex("^[0-9]{5}$", trim(city.value)) != null && length(regexall("[a-z]+", city.value)) > 0
}
var "digits" {
  expression = replace(city.value, "[^0-9]", "")
}
radio "favourite" {
  prompt = "Which is your favourite?"
  choices = concat(brands.selected, [{ value = 99, label = "None of them" }])
}
`);
    expect(findings(p)).toEqual([]);
  });

  it("checks the number of arguments, keyword arguments and literal patterns", async () => {
    const p = await program(`${questions}
var "a" {
  expression = join(brands.value, "|", "and")
}
var "b" {
  expression = formatList(brands.value, "et")
}
var "c" {
  expression = formatList(brands.value, city.value)
}
var "d" {
  expression = dateDiff(born.value, today(), "weeks")
}
var "e" {
  expression = today(1)
}
var "f" {
  expression = regex("[0-9]+(?<=5)", city.value)
}
var "g" {
  expression = replace(city.value, "\\\\d", "")
}
var "h" {
  expression = round()
}
`);
    const at = (name: string) =>
      findings(p).find(
        (f) => f.path === `program[${4 + "abcdefgh".indexOf(name)}].expression`,
      )?.reasons;
    expect(at("a")).toEqual(["join() takes exactly 2 arguments; found 3"]);
    expect(at("b")).toEqual([
      'argument 2 of formatList() must be the keyword "and" or "or"',
    ]);
    expect(at("c")).toEqual([
      'argument 2 of formatList() must be the keyword "and" or "or"',
    ]);
    expect(at("d")).toEqual([
      'argument 3 of dateDiff() must be the keyword "years", "months" or "days"',
    ]);
    expect(at("e")).toEqual(["today() takes no arguments; found 1"]);
    expect(at("f")).toEqual([
      "regex(): pattern uses a lookbehind at position 7, which is outside the portable pattern subset",
    ]);
    expect(at("g")).toEqual([
      'replace(): pattern uses the escape "\\d" at position 1, which is outside the portable pattern subset',
    ]);
    expect(at("h")).toEqual(["round() takes 1 to 2 arguments; found 0"]);
    expect(findings(p).every((f) => f.level === "low")).toBe(true);
  });

  it("leaves a pattern computed at runtime to the host", async () => {
    const p = await program(`${questions}
var "matched" {
  expression = regex(city.value, "anything") != null
}
`);
    expect(findings(p)).toEqual([]);
  });

  it("has no names beyond the registry, so script globals are unknown", async () => {
    const p = await program(`${questions}
var "rounded" {
  expression = share.value * Math.PI
}
`);
    expect(findings(p)).toEqual([
      {
        path: "program[4].expression",
        level: "medium",
        reasons: ['expression references undeclared identifier "Math"'],
      },
    ]);
  });

  it("reports a call to a function that is not registered, wherever it is written", async () => {
    const p = await program(`${questions}
quota "FINAL_AGE" {
  cell "young" {
    when  = share.value < 25
    limit = 10
  }
}
display "d" {
  content = "\${upperr(brands.selected[0].label)} \${shares(1)}"
  when    = quotaFull(FINAL_AGE.young)
}
var "v" {
  expression = [for x in brands.value : x(1) if lenght(brands.value) > 0]
}
`);
    expect(findings(p)).toEqual([
      {
        path: "program[5].content",
        level: "low",
        reasons: [
          'unknown function "upperr"; did you mean upper()?',
          'unknown function "shares"',
        ],
      },
      {
        path: "program[5].when",
        level: "low",
        reasons: ['unknown function "quotaFull"'],
      },
      {
        path: "program[6].expression",
        level: "low",
        reasons: [
          'unknown function "x"',
          'unknown function "lenght"; did you mean length()?',
        ],
      },
    ]);
  });

  it("leaves registered functions, comprehensions, objects and file() alone", async () => {
    const p = await program(`${questions}
table "codes" {
  rows = [{ code = 1, region = "North" }]
}
var "v" {
  expression = {
    picked = [for c in brands.selected : upper(c.label) if contains(brands.value, c.value)]
    region = lookup(codes, "code", 1, "region")
    count  = length(rows(codes))
  }
}
display "d" {
  content = "![Logo](\${file("logo.png").url}) \${formatList([for c in brands.selected : c.label], "and")}"
}
`);
    expect(findings(p)).toEqual([]);
  });

  it("types results, and concat keeps the type of its items", async () => {
    const p = await program(`${questions}
choiceList "extra" {
  choices = [{ value = 98, label = "Other" }]
}
`);
    expect(typeOf(p, "concat([1, 2], [3])")).toBe("Array<integer>");
    expect(typeOf(p, 'concat(["a"], "b")')).toBe("Array<string>");
    expect(typeOf(p, "concat(brands.value, [4.5])")).toBe(
      "Array<integer | number>",
    );
    expect(typeOf(p, "concat(brands.selected, extra.choices)[0].label")).toBe(
      "string",
    );
    expect(typeOf(p, 'formatList(brands.value, "or")')).toBe("string");
    expect(typeOf(p, 'join(brands.value, ",")')).toBe("string");
    expect(typeOf(p, "containsAny(brands.value, [1])")).toBe("boolean");
    expect(typeOf(p, "today()")).toBe("string");
    expect(typeOf(p, 'dateDiff(born.value, today(), "days")')).toBe("integer");
    expect(typeOf(p, "year(born.value)")).toBe("integer");
    expect(typeOf(p, "round(share.value, 2)")).toBe("number");
    expect(typeOf(p, "trim(city.value)")).toBe("string");
  });

  it("checks a typed field against a function's result", async () => {
    const p = await program(`${questions}
var "count" {
  type = "number"
  expression = formatList(brands.value, "and")
}
`);
    expect(findings(p)).toEqual([
      {
        path: "program[4].expression",
        level: "low",
        reasons: ["expression produces string but this field expects number"],
      },
    ]);
  });
});
