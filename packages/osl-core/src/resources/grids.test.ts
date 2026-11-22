import { describe, expect, it } from "vitest";
import {
  compileHcl,
  localizeProgram,
  ProgramSchema,
  serializeProgramToHcl,
  translatableFields,
  verifyProgram,
  type Program,
} from "../index.ts";
import { buildResourceScopes } from "./scopes.ts";
import { synthesizeGridColumnTerminates } from "../synthesize.ts";
import { resourceTypeEnvironment } from "../expressions/type-environment.ts";
import {
  formatValueType,
  inferExpressionType,
} from "../expressions/value-types.ts";

async function compile(source: string) {
  const result = await compileHcl(source);
  expect(result.error).toBeUndefined();
  return result.program as Program;
}
async function program(source: string): Promise<Program> {
  return ProgramSchema.parse(await compile(source));
}
async function schemaIssues(source: string) {
  const parsed = ProgramSchema.safeParse(await compile(source));
  return parsed.success
    ? []
    : parsed.error.issues.map((issue) => [issue.path, issue.message]);
}
function findings(p: Program) {
  return verifyProgram(p).triage.map((f) => [f.path, f.level, ...f.reasons]);
}
function typeOf(p: Program, expression: string) {
  const index = buildResourceScopes(p);
  const env = resourceTypeEnvironment(
    index,
    index.byPath.get(`program[${p.length - 1}]`)!,
  );
  return formatValueType(inferExpressionType(expression, env));
}

const all = `choiceList "brands" {
  choices = [{ value = "acme", label = "Acme" }, { value = "bolt", label = "Bolt" }]
}
radioGrid "taste" {
  prompt      = "How do you rate each flavour?"
  rows        = [
    { value = "sweet", label = "Sweet", leftLabel = "Too little", rightLabel = "Too much" },
    { key = "sour", label = "Sour flavours", order = "flip", choices = [{ value = "lemon", label = "Lemon" }, { value = "lime", label = "Lime", locked = true }] }
  ]
  columns     = [{ value = 1, label = "Poor" }, { value = 2, label = "Good" }, { value = 9, label = "Don't know", locked = true }]
  rowOrder    = "shuffle"
  columnOrder = "flip"
  columnMin   = 0
  columnMax   = 2
  messages    = { required = "Please rate every flavour.", range = "Use each rating at most twice." }
}
checkboxGrid "seen" {
  prompt      = "Where have you seen each brand?"
  annotations = { "osl/widget" = "cardSort" }
  rows        = brands.choices
  columns     = [{ value = "tv", label = "TV" }, { value = "web", label = "Online" }, { value = "none", label = "Nowhere", exclusive = true }]
  min         = 1
  max         = 2
  columnMax   = 2
}
numberGrid "spend" {
  prompt   = "How much do you spend on each, per week and per month?"
  rows     = [{ value = "food", label = "Food" }, { value = "fuel", label = "Fuel" }]
  columns  = [{ value = "week", label = "Week" }, { value = "month", label = "Month" }]
  integer  = true
  min      = 0
  max      = 5000
  prefix   = "$"
  optOut   = [{ value = "dk", label = "Don't know" }]
  messages = { required = "Please fill in every cell.", range = "Between 0 and 5000." }
}
numberGrid "points" {
  prompt    = "Share 100 points between the brands."
  rows      = brands.choices
  min       = 0
  columnSum = 100
  suffix    = "pts"
}
textGrid "contacts" {
  prompt   = "Who would you ask for advice?"
  rows     = [{ value = "first", label = "First" }, { value = "second", label = "Second" }]
  columns  = [{ value = "name", label = "Name" }, { value = "email", label = "Email" }]
  pattern  = "[^<>]*"
  maxLength = 80
  optional = true
  messages = { length = "Keep it under 80 characters." }
}
textGrid "notes" {
  prompt = "One word for each brand."
  rows   = brands.choices
  format = "url"
}
`;

describe("grids", () => {
  it("compile, verify cleanly and round-trip through HCL", async () => {
    const p = await program(all);
    expect(p.map((r) => r.kind)).toEqual([
      "choiceList",
      "radioGrid",
      "checkboxGrid",
      "numberGrid",
      "numberGrid",
      "textGrid",
      "textGrid",
    ]);
    expect(p[1]).toMatchObject({
      rows: {
        kind: "static",
        choices: [
          {
            value: "sweet",
            label: "Sweet",
            leftLabel: "Too little",
            rightLabel: "Too much",
          },
          { key: "sour", order: "flip" },
        ],
      },
      rowOrder: "shuffle",
      columnOrder: "flip",
      columnMin: 0,
      columnMax: 2,
      messages: { range: "Use each rating at most twice." },
    });
    expect(p[2]).toMatchObject({
      rows: { kind: "expression", expression: "brands.choices" },
      min: 1,
      max: 2,
      annotations: { "osl/widget": "cardSort" },
    });
    expect(p[3]).toMatchObject({
      integer: true,
      prefix: "$",
      optOut: [{ value: "dk", label: "Don't know" }],
    });
    expect(p[4]).toMatchObject({ columnSum: 100, suffix: "pts" });
    expect(p[4]).not.toHaveProperty("columns");
    expect(p[5]).toMatchObject({ pattern: "[^<>]*", maxLength: 80 });
    expect(findings(p)).toEqual([]);
    expect(await program(serializeProgramToHcl(p))).toEqual(p);
  });

  it("read answers by row value, typed from the cells", async () => {
    const p = await program(all + 'var "probe" {\n expression = 1\n}');
    expect(typeOf(p, 'taste.value["sweet"]')).toBe("integer | null");
    expect(typeOf(p, 'taste.selected["sweet"].label')).toBe("string");
    expect(typeOf(p, 'seen.value["acme"]')).toBe("Array<string>");
    expect(typeOf(p, '[for c in seen.selected["acme"] : c.label]')).toBe(
      "Array<string>",
    );
    expect(typeOf(p, 'spend.value["food"]["week"]')).toBe("integer | null");
    expect(typeOf(p, 'points.value["acme"]')).toBe("number | null");
    expect(typeOf(p, 'contacts.value["first"]["email"]')).toBe("string | null");
    expect(typeOf(p, 'notes.value["acme"]')).toBe("string | null");
    expect(typeOf(p, "spend.optOut")).toBe("string | null");
    expect(typeOf(p, "[for r in taste.rows : r.label]")).toBe("Array<string>");
    expect(typeOf(p, "[for c in seen.columns : c.value]")).toBe(
      "Array<string>",
    );
  });

  it("expose exactly their own members", async () => {
    const p = await program(
      all +
        `var "probe" {
  expression = [taste.optOut, spend.selected, taste.cols, taste.answerCount, notes.columns, contacts.columns]
}
`,
    );
    expect(findings(p)).toEqual([
      [
        "program[7].expression",
        "low",
        'expression references "taste.optOut" but radioGrid does not expose ".optOut"',
        'expression references "spend.selected" but numberGrid does not expose ".selected"',
        'expression references "taste.cols" but radioGrid does not expose ".cols"',
        'expression references "taste.answerCount" but radioGrid does not expose ".answerCount"',
        'expression references "notes.columns" but textGrid "notes" does not expose ".columns": it declares no `columns`; each row holds one cell',
      ],
    ]);
  });

  it("require a prompt, rows and, on the pick grids, columns", async () => {
    for (const [source, message] of [
      ['radioGrid "g" {\n rows = []\n columns = []\n}', /requires prompt/],
      [
        'numberGrid "g" {\n prompt = "G"\n columns = []\n}',
        /numberGrid "g" must declare `rows`/,
      ],
      [
        'checkboxGrid "g" {\n prompt = "G"\n rows = []\n}',
        /checkboxGrid "g" must declare `columns`/,
      ],
      [
        'radioGrid "g" {\n prompt = "G"\n rows = "taste"\n columns = []\n}',
        /radioGrid "g" rows must be a list of choices or an expression/,
      ],
    ] as const)
      expect((await compileHcl(source)).error).toMatch(message);
  });

  it("take only the entry settings each list allows", async () => {
    for (const [entry, message] of [
      [
        'rows = [{ value = 1, label = "A", exclusive = true }]\n columns = [{ value = 1, label = "X" }]',
        'Unknown attribute "exclusive" on a choice of radioGrid "g".',
      ],
      [
        'rows = [{ value = 1, label = "A", terminate = { outcome = out } }]\n columns = [{ value = 1, label = "X" }]',
        'Unknown attribute "terminate" on a choice of radioGrid "g".',
      ],
      [
        'rows = [{ value = 1, label = "A" }]\n columns = [{ value = 1, label = "X", leftLabel = "L" }]',
        'Unknown attribute "leftLabel" on a choice.',
      ],
      [
        'rows = [{ value = 1, label = "A" }]\n columns = [{ value = 1, label = "X", exclusive = true }]',
        'Unknown attribute "exclusive" on a choice of radioGrid "g".',
      ],
      [
        'rows = [{ value = 1, label = "A" }]\n columns = [{ value = 1, label = "X", otherSpecify = true }]',
        'Unknown attribute "otherSpecify" on a choice of radioGrid "g".',
      ],
    ] as const)
      expect(
        (await compileHcl(`radioGrid "g" {\n prompt = "G"\n ${entry}\n}`))
          .error,
      ).toContain(message);
    // `exclusive` is a checkboxGrid column setting.
    await program(
      'checkboxGrid "g" {\n prompt = "G"\n rows = [{ value = 1, label = "A" }]\n columns = [{ value = 1, label = "X" }, { value = 2, label = "Y", exclusive = true }]\n}',
    );
    // A column ends the survey only on the pick grids.
    for (const kind of ["numberGrid", "textGrid"])
      expect(
        (
          await compileHcl(
            `${kind} "g" {\n prompt = "G"\n rows = [{ value = 1, label = "A" }]\n columns = [{ value = 1, label = "X", terminate = true }]\n}`,
          )
        ).error,
      ).toContain(`Unknown attribute "terminate" on a choice of ${kind} "g".`);
  });

  it("end the survey when a terminating column is picked in any row", async () => {
    const p = await program(`outcome "nonUser" { disposition = "screenOut" }
radioGrid "usage" {
  prompt  = "How often do you use each?"
  rows    = [{ value = "app", label = "The app" }, { value = "site", label = "The site" }]
  columns = [
    { value = 1, label = "Often" },
    { value = 8, label = "Never heard of it", terminate = true },
    { value = 9, label = "Refuse", terminate = { outcome = nonUser, message = "Thank you." } }
  ]
}
checkboxGrid "seen" {
  prompt  = "Where did you see each?"
  rows    = [{ value = "app", label = "The app" }]
  columns = [
    { value = "tv", label = "TV" },
    { value = "none", label = "Nowhere", exclusive = true, terminate = { outcome = nonUser } }
  ]
}`);
    expect(findings(p)).toEqual([]);
    expect(await program(serializeProgramToHcl(p))).toEqual(p);
    expect(
      translatableFields(p)
        .filter((f) => f.field.includes("terminate"))
        .map((f) => [f.element, f.field]),
    ).toEqual([["usage", "columns.9.terminate.message"]]);
    const usage = p[1] as Extract<Program[number], { kind: "radioGrid" }>;
    const seen = p[2] as Extract<Program[number], { kind: "checkboxGrid" }>;
    const terminates = [
      ...synthesizeGridColumnTerminates(usage),
      ...synthesizeGridColumnTerminates(seen),
    ];
    expect(terminates).toEqual([
      {
        kind: "terminate",
        name: "usage_term_screenOut",
        outcome: "screenOut",
        when: "contains([for row, pick in usage.value : pick], 8)",
      },
      {
        kind: "terminate",
        name: "usage_term_nonUser",
        outcome: "nonUser",
        message: "Thank you.",
        when: "contains([for row, pick in usage.value : pick], 9)",
      },
      {
        kind: "terminate",
        name: "seen_term",
        outcome: "nonUser",
        when: 'length([for row, picks in seen.value : row if contains(picks, "none")]) > 0',
      },
    ]);
    // The synthesized conditions are valid OSL.
    expect(findings([...p, ...terminates])).toEqual([]);
  });

  it("report a terminating column whose outcome is not declared", async () => {
    const p = await program(`radioGrid "usage" {
  prompt  = "How often?"
  rows    = [{ value = "app", label = "The app" }]
  columns = [{ value = 1, label = "Often" }, { value = 8, label = "Never", terminate = { outcome = missing } }]
}`);
    expect(findings(p)).toEqual([
      [
        "program[0].columns.choices[1].terminate.outcome",
        "low",
        'outcome "missing" is not declared',
      ],
    ]);
  });

  it("keep row and column values unique and orders known", async () => {
    expect(
      await schemaIssues(
        'radioGrid "g" {\n prompt = "G"\n rows = [{ value = 1, label = "A" }, { key = "k", label = "K", choices = [{ value = 1, label = "B" }] }]\n columns = [{ value = 1, label = "X" }, { value = 1, label = "Y" }]\n rowOrder = "random"\n}',
      ),
    ).toEqual([
      [
        [0, "rows", "choices", 1, "choices", 0, "value"],
        "radioGrid rows choice values must be unique by type and value",
      ],
      [
        [0, "columns", "choices", 1, "value"],
        "radioGrid columns choice values must be unique by type and value",
      ],
      [
        [0, "rowOrder"],
        'Invalid option: expected one of "shuffle"|"alphabetical"|"rotate"|"flip"',
      ],
    ]);
  });

  it("reject inconsistent counts and limits", async () => {
    expect(
      await schemaIssues(
        'checkboxGrid "g" {\n prompt = "G"\n rows = [{ value = 1, label = "A" }]\n columns = [{ value = 1, label = "X" }]\n min = 3\n max = 2\n columnMin = 2\n columnMax = 1\n}',
      ),
    ).toEqual([
      [[0, "min"], "min must not exceed max"],
      [[0, "columnMin"], "columnMin must not exceed columnMax"],
    ]);
    expect(
      await schemaIssues(
        'numberGrid "g" {\n prompt = "G"\n rows = [{ value = 1, label = "A" }]\n integer = true\n min = 5\n max = 1\n rowSum = 10.5\n}',
      ),
    ).toEqual([
      [[0, "min"], "min must not exceed max"],
      [[0, "rowSum"], "rowSum must be a whole number when integer = true"],
      [
        [0, "rowSum"],
        "rowSum needs columns: without them each row holds one cell; use columnSum to total the cells",
      ],
    ]);
    expect(
      await schemaIssues(
        'textGrid "g" {\n prompt = "G"\n rows = [{ value = 1, label = "A" }]\n minLength = 9\n maxLength = 3\n}',
      ),
    ).toEqual([[[0, "minLength"], "minLength must not exceed maxLength"]]);
    expect(
      await schemaIssues(
        'textGrid "g" {\n prompt = "G"\n rows = [{ value = 1, label = "A" }]\n format = "zip"\n}',
      ),
    ).toEqual([
      [[0, "format"], 'Invalid option: expected one of "email"|"phone"|"url"'],
    ]);
  });

  it("accept only the messages whose failure can occur on the grid", async () => {
    const grid = (kind: string, messages: string) =>
      `${kind} "g" {\n prompt = "G"\n rows = [{ value = 1, label = "A" }]\n columns = [{ value = 1, label = "X" }, { value = 2, label = "Y" }]\n messages = { ${messages} }\n}`;
    expect(
      await schemaIssues(grid("radioGrid", 'required = "a", range = "b"')),
    ).toEqual([]);
    expect(await schemaIssues(grid("checkboxGrid", 'length = "a"'))).toEqual([
      [[0, "messages"], 'Unrecognized key: "length"'],
    ]);
    expect(await schemaIssues(grid("numberGrid", 'format = "a"'))).toEqual([
      [[0, "messages"], 'Unrecognized key: "format"'],
    ]);
    expect(
      await schemaIssues(
        grid("textGrid", 'required = "a", length = "b", format = "c"'),
      ),
    ).toEqual([]);
    expect(await schemaIssues(grid("textGrid", 'range = "a"'))).toEqual([
      [[0, "messages"], 'Unrecognized key: "range"'],
    ]);
    // Only a numberGrid totals its cells.
    expect(
      await schemaIssues(grid("numberGrid", 'required = "a", sum = "b"')),
    ).toEqual([]);
    expect(await schemaIssues(grid("radioGrid", 'sum = "a"'))).toEqual([
      [[0, "messages"], 'Unrecognized key: "sum"'],
    ]);
  });

  it("total rows or columns to a number or to an expression", async () => {
    const source = (sum: string) => `number "budget" {
  prompt = "How many points do you have?"
  integer = true
}
numberGrid "share" {
  prompt   = "Share your points between the brands."
  rows     = [{ value = "acme", label = "Acme" }, { value = "bolt", label = "Bolt" }]
  columns  = [{ value = "now", label = "Now" }, { value = "later", label = "Later" }]
  ${sum}
  messages = { sum = "The points must add up to \${budget.value}." }
}`;
    const p = await program(source("rowSum = budget.value\n  columnSum = 100"));
    expect(p[1]).toMatchObject({ rowSum: "budget.value", columnSum: 100 });
    expect(findings(p)).toEqual([]);
    expect(await program(serializeProgramToHcl(p))).toEqual(p);
    expect(
      translatableFields(p)
        .filter((f) => f.field.startsWith("messages"))
        .map((f) => [f.field, f.text]),
    ).toEqual([["messages.sum", "The points must add up to ${budget.value}."]]);
    expect(
      findings(
        await program(
          source("rowSum = missing.value\n  columnSum = budget.value > 1"),
        ),
      ),
    ).toEqual([
      [
        "program[1].columnSum",
        "low",
        "expression produces boolean but this field expects number",
      ],
      [
        "program[1].rowSum",
        "medium",
        'expression references undeclared identifier "missing"',
      ],
    ]);
    expect(findings(await program(source("rowSum = budget")))).toEqual([
      [
        "program[1].rowSum",
        "low",
        '"budget" is a number, not its answer: write `budget.value` to read the answer',
      ],
    ]);
  });

  it("flag a radioGrid with one column, a column minimum no row count can meet, and a pattern outside the subset", async () => {
    const p = await program(
      [
        'radioGrid "a" {\n prompt = "A"\n rows = [{ value = 1, label = "R" }, { value = 2, label = "S" }]\n columns = [{ value = 1, label = "X" }]\n columnMin = 3\n}',
        'textGrid "b" {\n prompt = "B"\n rows = [{ value = 1, label = "R" }]\n pattern = "(a)\\\\1"\n}',
      ].join("\n"),
    );
    expect(findings(p)).toEqual([
      ["program[0].columnMin", "low", "columnMin is 3 but the grid has 2 rows"],
      [
        "program[0].columns",
        "low",
        "radioGrid has fewer than 2 columns, so each row has nothing to pick between",
      ],
      [
        "program[1].pattern",
        "low",
        "pattern uses a backreference at position 4, which is outside the portable pattern subset",
      ],
    ]);
  });

  it("check a row's condition and its end labels like any choice", async () => {
    const p = await program(
      'radioGrid "g" {\n prompt = "G"\n rows = [{ value = 1, label = "A", when = g.answered, leftLabel = "<script>x</script>" }]\n columns = [{ value = 1, label = "X" }, { value = 2, label = "Y" }]\n}',
    );
    const reasons = findings(p).flatMap(([path, , ...rest]) =>
      rest.map((reason) => `${path}: ${reason}`),
    );
    expect(
      reasons.some((r) =>
        r.startsWith(
          'program[0].rows.choices[0].when: choice "1" `when` references its own parent "g"',
        ),
      ),
    ).toBe(true);
    expect(
      reasons.some((r) => r.startsWith("program[0].rows.choices[0].leftLabel")),
    ).toBe(true);
  });

  it("make labels, end labels, wording and literal entries of an expression translatable", async () => {
    const p = await program(
      all.replace(
        'rows   = brands.choices\n  format = "url"',
        'rows   = concat(brands.choices, [{ value = "other", label = "Another brand" }])\n  format = "url"',
      ),
    );
    expect(
      translatableFields(p)
        .filter((f) => ["taste", "spend", "notes"].includes(f.element))
        .map((f) => [f.element, f.field]),
    ).toEqual([
      ["taste", "rows.sweet.label"],
      ["taste", "rows.sweet.leftLabel"],
      ["taste", "rows.sweet.rightLabel"],
      ["taste", "rows.sour.label"],
      ["taste", "rows.lemon.label"],
      ["taste", "rows.lime.label"],
      ["taste", "columns.1.label"],
      ["taste", "columns.2.label"],
      ["taste", "columns.9.label"],
      ["taste", "prompt"],
      ["taste", "messages.required"],
      ["taste", "messages.range"],
      ["spend", "rows.food.label"],
      ["spend", "rows.fuel.label"],
      ["spend", "columns.week.label"],
      ["spend", "columns.month.label"],
      ["spend", "prompt"],
      ["spend", "optOut.dk.label"],
      ["spend", "messages.required"],
      ["spend", "messages.range"],
      ["spend", "prefix"],
      ["notes", "prompt"],
      ["notes", "rows.other.label"],
    ]);
  });
});

describe("grid translations", () => {
  it("localize a literal entry written inside a rows or columns expression", async () => {
    const p = await program(
      'choiceList "brands" {\n choices = [{ value = "acme", label = "Acme" }]\n}\nradioGrid "g" {\n prompt = "G"\n rows = concat(brands.choices, [{ value = "x", label = "Another" }])\n columns = concat([{ value = 1, label = "Low" }], [{ value = 2, label = "High" }])\n}',
    );
    const fr = localizeProgram(p, "fr", [
      {
        locale: "fr",
        translations: {
          g: {
            "rows.x.label": "Une autre",
            "columns.2.label": "Haut",
          },
        },
      },
    ]);
    expect(fr[1]).toMatchObject({
      rows: {
        expression:
          'concat(brands.choices, [{ value = "x", label = "Une autre" }])',
      },
      columns: {
        expression:
          'concat([{ value = 1, label = "Low" }], [{ value = 2, label = "Haut" }])',
      },
    });
  });
});

describe("number prefix and suffix", () => {
  it("are translatable wording around the box", async () => {
    const p = await program(
      'number "price" {\n prompt = "Price?"\n prefix = "$"\n suffix = "per month"\n}',
    );
    expect(p[0]).toMatchObject({ prefix: "$", suffix: "per month" });
    expect(translatableFields(p).map((f) => f.field)).toEqual([
      "prompt",
      "prefix",
      "suffix",
    ]);
    expect(await program(serializeProgramToHcl(p))).toEqual(p);
  });
});
