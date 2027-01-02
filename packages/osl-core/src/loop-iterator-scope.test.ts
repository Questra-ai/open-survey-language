import { describe, expect, it } from "vitest";
import { compileHcl, ProgramSchema } from "./index.ts";
import type { Program } from "./types.ts";
import { verifyProgram } from "./verifier.ts";

async function findings(source: string) {
  const compiled = await compileHcl(source);
  expect(compiled.error).toBeUndefined();
  return verifyProgram(ProgramSchema.parse(compiled.program)).triage.map(
    (t) => [t.path, t.reasons.join("\n")] as const,
  );
}
const brands = `checkbox "Q1" {
  prompt = "Which brands do you know?"
  choices = [{ value = 1, label = "Acme" }, { value = 2, label = "Bolt" }]
}
`;
const loop = (body: string) => `${brands}forEach "brand" {
  over = shuffle(Q1.selected)
  radio "rating" {
    prompt = "How would you rate \${brand.item.label}?"
    choices = [{ value = 1, label = "Poor" }, { value = 5, label = "Good" }]
  }
${body}
}
`;

describe("the loop's name is the handle", () => {
  it("reads the current pass inside the body and siblings bare", async () => {
    expect(
      await findings(
        loop(
          'text "why" {\n prompt = "Pass ${brand.index + 1}: why ${rating.value}?"\n when = rating.value <= 1\n}',
        ),
      ),
    ).toEqual([]);
  });

  it("restores scope after nested bodies and keeps item and index inside", async () => {
    const p: Program = [
      {
        kind: "forEach",
        name: "Outer",
        over: '[{value:1,label:"One"}]',
        body: [
          {
            kind: "forEach",
            name: "Inner",
            over: 'Outer.item.value == 1 ? [{value:2,label:"Two"}] : null',
            body: [
              {
                kind: "number",
                name: "Answer",
                prompt: "Answer",
                validation: [
                  {
                    expression:
                      "Answer.value == Inner.item.value + Outer.item.value",
                  },
                ],
              },
            ],
          },
          {
            kind: "number",
            name: "Sibling",
            prompt: "Sibling",
            validation: [{ expression: "Sibling.value == Outer.index" }],
          },
        ],
      },
      { kind: "var", name: "Leaked", expression: "Answer.value" },
      { kind: "var", name: "Outside", expression: "Outer.item.value" },
      { kind: "var", name: "NoMember", expression: "Outer.Sibling" },
      {
        kind: "var",
        name: "Nested",
        expression:
          "length(Outer) > 0 && length(Outer[0].Inner) > 0 ? Outer[0].Inner[0].Answer.value : null",
      },
    ];
    const triage = verifyProgram(p).triage;
    const at = (i: number) =>
      triage
        .filter((t) => t.path.startsWith(`program[${i}]`))
        .flatMap((t) => t.reasons);
    expect(at(0)).toEqual([]);
    expect(at(1).join(" ")).toContain('undeclared identifier "Answer"');
    expect(at(2)).toEqual([
      '`Outer.item` is only valid inside the body of forEach "Outer", where it means the current pass; elsewhere read a pass by index (`Outer[0].item`) or iterate with `[for pass in Outer : pass.item]`',
    ]);
    expect(at(3)).toEqual([
      'forEach "Outer" has no member "Sibling": it is the list of its passes. Read a pass by index (`Outer[0].Sibling`) or iterate with `[for pass in Outer : pass.Sibling]`',
    ]);
    expect(at(4)).toEqual([]);
  });

  it("types a pass from its item, index and every member of the body's elements", async () => {
    const result = await findings(
      loop(
        `page "more" {
  custom "shelf" {
    component = "acme/shelf"
    outputs   = { picks = { type = "array", items = { type = "string" } } }
  }
  radioGrid "grid" {
    prompt  = "Rate"
    rows    = [{ value = "taste", label = "Taste" }]
    columns = [{ value = 1, label = "Low" }, { value = 2, label = "High" }]
  }
}`,
      ) +
        `var "picked" {
  expression = [for pass in brand : length(pass.shelf.picks) + pass.index]
}
var "labels" {
  expression = [for pass in brand : pass.item.label if pass.rating.answered && pass.grid.value["taste"] == 2]
}
var "wrong" {
  expression = [for pass in brand : pass.shelf.nope]
}
`,
    );
    expect(result).toEqual([
      [
        "program[4].expression",
        'expression object does not expose member "nope"',
      ],
    ]);
  });

  it("reports an unknown member of a pass's element in every field that holds an expression", async () => {
    const result = await findings(`choiceList "claims" {
  choices = [{ value = 1, label = "A" }, { value = 2, label = "B" }, { value = 3, label = "C" }]
}
table "design" {
  from    = file("design.csv")
  columns = { version = "number", task = "number", item = "number" }
}
pick "sets" {
  from = design.versions
}
forEach "tasks" {
  over = sets.value[0].tasks
  maxdiff "Q1" {
    prompt     = "Which?"
    set        = tasks.item
    items      = claims.choices
    mostLabel  = "Most"
    leastLabel = "Least"
  }
}
var "picks" {
  expression = [for t in tasks : t.Q1.mostx]
}
display "shown" {
  when    = length([for t in tasks : t.Q1.mosty]) > 0
  content = "\${length([for t in tasks : t.Q1.mostz])}"
}
forEach "again" {
  over = [for t in tasks : t.Q1.mostw]
  display "each" {
    content = "Again."
  }
}
`);
    expect(result).toEqual([
      [
        "program[4].expression",
        'expression object does not expose member "mostx"',
      ],
      [
        "program[5].content",
        'expression object does not expose member "mostz"',
      ],
      ["program[5].when", 'expression object does not expose member "mosty"'],
      ["program[6].over", 'expression object does not expose member "mostw"'],
    ]);
  });
});

describe("loop indexes", () => {
  const body = (expression: string) =>
    loop(`text "probe" {\n prompt = "\${${expression}}"\n}`);
  it.each([
    "brand.index > 0 && brand[brand.index - 1].rating.value > 3",
    "brand.index >= 2 ? brand[brand.index - 2].item.label : null",
    "brand.index + 1 < length(brand) ? brand[brand.index + 1].item.label : null",
    "brand.index < length(brand) - 1 && brand[brand.index + 1].index > 0",
    "brand[brand.index].rating.value",
    "brand.index > 0 && brand[0].rating.value > 1",
  ])("accepts the guarded index %s", async (expression) => {
    expect(await findings(body(expression))).toEqual([]);
  });
  it("accepts a guard in the element's own when", async () => {
    expect(
      await findings(
        loop(
          'text "compare" {\n prompt = "Than ${brand[brand.index - 1].item.label}?"\n when = brand.index > 0\n}',
        ),
      ),
    ).toEqual([]);
  });
  it.each([
    [
      "brand[brand.index - 1].rating.value",
      "`brand[brand.index - 1]` can fall outside the list of passes on the first pass; guard it with `brand.index > 0`, as `brand.index > 0 ? … : null` for a value or `brand.index > 0 && …` in a condition",
    ],
    [
      "brand.index > 0 ? brand[brand.index - 2].item : null",
      "`brand[brand.index - 2]` can fall outside the list of passes on the first passes; guard it with `brand.index >= 2`, as `brand.index >= 2 ? … : null` for a value or `brand.index >= 2 && …` in a condition",
    ],
    [
      "brand.index + 1 < length(brand) && brand[brand.index + 1].rating.value > 1",
      '`brand[brand.index + 1]` reads the answers of a later pass, which can have no value inside the body of forEach "brand"; only its `item` and `index` can be read',
    ],
    [
      "brand[brand.index + 1].item.label",
      "`brand[brand.index + 1]` can fall outside the list of passes on the last pass; guard it with `brand.index + 1 < length(brand)`, as `brand.index + 1 < length(brand) ? … : null` for a value or `brand.index + 1 < length(brand) && …` in a condition",
    ],
    [
      "brand[1].rating.value",
      '`brand[1]` reads answers inside the body of forEach "brand", where pass 1 may come after the current one and have no answers yet; guard it with `brand.index > 1`, as `brand.index > 1 ? … : null` for a value or `brand.index > 1 && …` in a condition',
    ],
    ["length(brand) > 1 ? brand[1].item.label : null", undefined],
    [
      "brand[rating.value].item",
      'the index into forEach "brand" must be a whole number, `brand.index`, or `brand.index` plus or minus a whole number',
    ],
  ])("judges %s", async (expression, reason) => {
    const result = await findings(body(expression));
    expect(result).toEqual(
      reason === undefined ? [] : [["program[1].body[1].prompt", reason]],
    );
  });

  it("takes a condition of a text as the guard of the words it chooses", async () => {
    const before = (words: string) => `Before: ${words}.`;
    const previous = "brand[brand.index - 1].rating.value";
    const unguarded = [
      [
        "program[1].body[1].prompt",
        "`brand[brand.index - 1]` can fall outside the list of passes on the first pass; guard it with `brand.index > 0`, as `brand.index > 0 ? … : null` for a value or `brand.index > 0 && …` in a condition",
      ],
    ];
    const prompt = (text: string) =>
      findings(loop(`text "why" { prompt = "${text}" }`));
    expect(
      await prompt(before(`\${brand.index > 0 ? ${previous} : "none"}`)),
    ).toEqual([]);
    expect(
      await prompt(
        before(
          `%{if brand.index > 0}gave \${${previous}} to it%{else}none%{endif}`,
        ),
      ),
    ).toEqual([]);
    expect(
      await prompt(before(`\${brand.index > 0 ? "none" : ${previous}}`)),
    ).toEqual(unguarded);
    expect(
      await prompt(before(`%{if brand.index > 0}some%{endif} \${${previous}}`)),
    ).toEqual(unguarded);
  });

  it("checks outside the loop by index, and literal indexes into a list of known length outright", async () => {
    const result = await findings(
      `forEach "fixed" {
  over = ["a", "b", "c"]
  text "t" { prompt = "\${fixed.item}" }
}
var "first" { expression = fixed[0].t.value }
var "last" { expression = fixed[2].item }
var "beyond" { expression = fixed[3].t.value }
var "negative" { expression = fixed[-1].item }
${loop("")}var "dynamic" { expression = brand[0].rating.value }
var "guarded" { expression = length(brand) > 0 ? brand[0].rating.value : null }
var "count" { expression = length([for pass in brand : pass if pass.rating.value <= 2]) }
`,
    );
    expect(result).toEqual([
      [
        "program[3].expression",
        '`fixed[3]` is out of range: forEach "fixed" has 3 passes (indexes 0 to 2)',
      ],
      [
        "program[4].expression",
        "`fixed[-1]` is out of range: a pass is read from index 0",
      ],
      [
        "program[7].expression",
        "`brand[0]` can fall outside the list of passes; guard it with `length(brand) > 0`, as `length(brand) > 0 ? … : null` for a value or `length(brand) > 0 && …` in a condition",
      ],
    ]);
  });
});
