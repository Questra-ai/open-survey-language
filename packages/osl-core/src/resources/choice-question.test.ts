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
import { resourceTypeEnvironment } from "../expressions/type-environment.ts";
import {
  formatValueType,
  inferExpressionType,
} from "../expressions/value-types.ts";

async function program(source: string): Promise<Program> {
  const result = await compileHcl(source);
  expect(result.error).toBeUndefined();
  return ProgramSchema.parse(result.program);
}

async function compileError(source: string) {
  return (await compileHcl(source)).error;
}

const findings = (p: Program) =>
  verifyProgram(p).triage.map((f) => ({
    path: f.path,
    level: f.level,
    reasons: f.reasons,
  }));

const grouped = `outcome "nonBuyer" { disposition = "screenOut" }
checkbox "Q1" {
  prompt = "Which brands have you bought?"
  order  = "rotate"
  choices = [
    {
      key     = "domestic"
      label   = "Domestic brands"
      order   = "shuffle"
      locked  = true
      choices = [
        { value = 1, label = "Acme" },
        { value = 2, label = "Bolt", when = true }
      ]
    },
    { value = 3, label = "Other", otherSpecify = { prompt = "Which?", required = true } },
    { value = 99, label = "None", exclusive = true, locked = true, terminate = { outcome = nonBuyer } }
  ]
}`;

describe("choice lists", () => {
  it("reads groups, order and every per-choice setting, and round-trips them", async () => {
    const p = await program(grouped);
    expect(p[1]).toMatchObject({
      order: "rotate",
      choices: {
        kind: "static",
        choices: [
          {
            key: "domestic",
            label: "Domestic brands",
            order: "shuffle",
            locked: true,
            choices: [
              { value: 1, label: "Acme" },
              { value: 2, label: "Bolt", when: "true" },
            ],
          },
          {
            value: 3,
            otherSpecify: { prompt: "Which?", required: true },
          },
          {
            value: 99,
            exclusive: true,
            locked: true,
            terminate: { outcome: "nonBuyer" },
          },
        ],
      },
    });
    expect(findings(p)).toEqual([]);
    expect(await program(serializeProgramToHcl(p))).toEqual(p);
  });

  it("reads an inline terminate as true or with an optional outcome and message", async () => {
    const p = await program(`outcome "nonBuyer" { disposition = "screenOut" }
radio "Q1" {
  prompt = "How often do you buy?"
  choices = [
    { value = 1, label = "Weekly" },
    { value = 2, label = "Never", terminate = true },
    { value = 3, label = "Rarely", terminate = { message = "Thank you for your time." } },
    { value = 4, label = "Not anymore", terminate = { outcome = nonBuyer, message = "Thanks." } },
    { value = 5, label = "Unsure", terminate = { outcome = screenOut } }
  ]
}`);
    expect(p[1]).toMatchObject({
      choices: {
        choices: [
          { value: 1 },
          { value: 2, terminate: {} },
          { value: 3, terminate: { message: "Thank you for your time." } },
          { value: 4, terminate: { outcome: "nonBuyer", message: "Thanks." } },
          { value: 5, terminate: { outcome: "screenOut" } },
        ],
      },
    });
    expect(findings(p)).toEqual([]);
    expect(serializeProgramToHcl(p)).toContain("terminate = true");
    expect(await program(serializeProgramToHcl(p))).toEqual(p);
    expect(
      translatableFields(p)
        .filter((f) => f.field.includes("terminate"))
        .map((f) => [f.element, f.field, f.text]),
    ).toEqual([
      ["Q1", "choices.3.terminate.message", "Thank you for your time."],
      ["Q1", "choices.4.terminate.message", "Thanks."],
    ]);
  });

  it.each([
    "brands.choices",
    "Q0.selected",
    "[for c in Q0.shown : c if contains(Q0.value, c.value)]",
    'concat(Q0.shown, [{ value = 97, label = "None of them" }])',
  ])("accepts any expression that produces choices: %s", async (choices) => {
    const p = await program(`choiceList "brands" {
  choices = [{ value = 1, label = "Acme" }, { value = 2, label = "Bolt" }]
}
checkbox "Q0" {
  prompt = "Which have you heard of?"
  choices = brands.choices
}
rank "Q1" {
  prompt = "Rank them."
  choices = ${choices}
}`);
    expect(p[2]).toMatchObject({ choices: { kind: "expression" } });
    expect(findings(p)).toEqual([]);
    expect(await program(serializeProgramToHcl(p))).toEqual(p);
  });

  it.each([
    "otherSpecify = true",
    "otherSpecify = false",
    'otherSpecify = { prompt = "Which?", required = true }',
    "locked = true",
    "locked = false",
    "exclusive = true",
    "when = Q0.value == 1",
    "terminate = true",
    'terminate = { message = "Thank you." }',
    'terminate = { outcome = nonBuyer, message = "Thank you." }',
    "terminate = { outcome = screenOut }",
  ])(
    "accepts a literal entry in an expression written as a literal list writes it: %s",
    async (setting) => {
      const source = (
        choices: string,
      ) => `outcome "nonBuyer" { disposition = "screenOut" }
radio "Q0" {
  prompt  = "Do you buy?"
  choices = [{ value = 1, label = "Yes" }, { value = 2, label = "No" }]
}
checkbox "Q1" {
  prompt  = "Which?"
  choices = ${choices}
}`;
      const entry = `{ value = 99, label = "Other", ${setting} }`;
      expect(findings(await program(source(`[${entry}]`)))).toEqual([]);
      expect(
        findings(
          await program(
            source(
              `concat(Q0.shown, [${entry}, { key = "g", label = "G", locked = false, choices = [${entry.replace("99", "98")}] }])`,
            ),
          ),
        ),
      ).toEqual([]);
    },
  );

  it("checks the outcome of an inline terminate written in an expression", async () => {
    const p = await program(`radio "Q0" {
  prompt  = "Do you buy?"
  choices = [{ value = 1, label = "Yes" }]
}
radio "Q1" {
  prompt  = "Which?"
  choices = concat(Q0.shown, [{ value = 98, label = "A", terminate = { outcome = missing } }, { value = 99, label = "B", terminate = { outcome = Q0 } }])
}`);
    expect(findings(p)).toEqual([
      {
        path: "program[1].choices.expression",
        level: "low",
        reasons: [
          'outcome "missing" is not declared',
          '"Q0" is not an outcome; a choice\'s `terminate.outcome` must name a declared `outcome` or a built-in one (`screenOut`, `complete` or `overQuota`)',
        ],
      },
    ]);
  });

  it.each([
    [
      'choices = { kind = "static", choices = [{ value = 1, label = "A" }] }',
      'radio "Q" choices must be a list of choices or an expression',
    ],
    [
      'choices = "brands"',
      'radio "Q" choices must be a list of choices or an expression',
    ],
    [
      "choices = [brands.choices]",
      'radio "Q" choices entries must be choices `{ value, label }` or groups `{ key, label, choices }`',
    ],
    [
      'choices = [{ value = 1, label = "A", colour = "red" }]',
      'Unknown attribute "colour" on a choice.',
    ],
    [
      'choices = [{ value = 1, label = "A", group = "g" }]',
      'Unknown attribute "group" on a choice.',
    ],
    [
      'choices = [{ value = 1, label = "A", exclusive = true }]',
      'Unknown attribute "exclusive" on a choice of radio "Q".',
    ],
    [
      'choices = [{ key = "g", label = "G", when = true, choices = [{ value = 1, label = "A" }] }]',
      'Unknown attribute "when" on a choice group.',
    ],
    [
      'choices = [{ key = "g", choices = [{ value = 1, label = "A" }] }]',
      'Choice group "g" requires a label.',
    ],
    [
      'choices = [{ key = "g", label = "G", choices = [] }]',
      'Choice group "g" requires a nonempty `choices` list.',
    ],
    [
      'choices = [{ key = "g", label = "G", choices = [{ key = "h", label = "H", choices = [{ value = 1, label = "A" }] }] }]',
      'Choice group "g" cannot contain another group; a group holds choices.',
    ],
    [
      'choices = [{ value = 1, label = "A", terminate = { outcome = "out" } }]',
      "A choice's terminate.outcome must name an outcome element without quotes",
    ],
    [
      'choices = [{ value = 1, label = "A", terminate = { outcome = out, reason = "Bye" } }]',
      `Unknown attribute "reason" on a choice's terminate.`,
    ],
    [
      'choices = [{ value = 1, label = "A", terminate = "out" }]',
      'A choice\'s terminate must be `true` or `{ outcome = <outcome name>, message = "…" }` with both fields optional',
    ],
  ])("rejects %s", async (choices, message) => {
    expect(
      await compileError(`outcome "out" { disposition = "screenOut" }
radio "Q" {
  prompt = "Pick"
  ${choices}
}`),
    ).toContain(message);
  });

  it.each([
    "exclusive = true",
    "terminate = { outcome = out }",
    "terminate = true",
  ])("rejects %s on a ranked choice", async (setting) => {
    expect(
      await compileError(`outcome "out" { disposition = "screenOut" }
rank "Q" {
  prompt = "Rank"
  choices = [{ value = 1, label = "A", ${setting} }]
}`),
    ).toContain(
      `Unknown attribute "${setting.split(" ")[0]}" on a choice of rank "Q".`,
    );
  });

  it("rejects an order that is not one of the four", async () => {
    const result = await compileHcl(`radio "Q" {
  prompt = "Pick"
  order = "random"
  choices = [{ value = 1, label = "A" }]
}`);
    expect(result.error).toBeUndefined();
    expect(ProgramSchema.safeParse(result.program).success).toBe(false);
  });

  it("reports a choice terminate that names no outcome, inside groups and lists too", async () => {
    const p = await program(`var "notAnOutcome" {
  type = "number"
  expression = 1
}
choiceList "shared" {
  choices = [{ value = 1, label = "A", terminate = { outcome = missing } }]
}
radio "Q" {
  prompt = "Pick"
  choices = [
    { key = "g", label = "G", choices = [{ value = 1, label = "A", terminate = { outcome = notAnOutcome } }] }
  ]
}`);
    expect(findings(p)).toEqual([
      {
        path: "program[1].choices[0].terminate.outcome",
        level: "low",
        reasons: ['outcome "missing" is not declared'],
      },
      {
        path: "program[2].choices.choices[0].choices[0].terminate.outcome",
        level: "low",
        reasons: [
          '"notAnOutcome" is not an outcome; a choice\'s `terminate.outcome` must name a declared `outcome` or a built-in one (`screenOut`, `complete` or `overQuota`)',
        ],
      },
    ]);
  });
});

describe("lists read from an element keep their settings", () => {
  // Every per-entry setting, in a shared list and in a group.
  const shared = `radio "S1" {
  prompt  = "Region?"
  choices = [{ value = 1, label = "North" }, { value = 2, label = "South" }]
}
outcome "nonBuyer" { disposition = "screenOut" }
choiceList "brands" {
  choices = [
    { value = 1, label = "Acme", when = S1.value == 1 },
    { value = 2, label = "Bolt", locked = true },
    { value = 3, label = "Cask", otherSpecify = { prompt = "Which?", required = true } },
    { value = 4, label = "Dune", otherSpecify = true },
    { value = 5, label = "Echo", terminate = { outcome = nonBuyer, message = "Thanks." } },
    { value = 6, label = "Fern", terminate = true },
    { value = 7, label = "Gale", exclusive = true },
    {
      key     = "more"
      label   = "More brands"
      order   = "shuffle"
      locked  = true
      choices = [{ value = 8, label = "Hale", when = S1.value == 2, locked = true }]
    }
  ]
}
radioGrid "G0" {
  prompt  = "Rate"
  rows    = [
    { value = 1, label = "Taste", leftLabel = "Bland", rightLabel = "Strong", when = S1.value == 1, locked = true },
    { key = "other", label = "Other", choices = [{ value = 2, label = "Smell" }] }
  ]
  columns = [
    { value = 1, label = "Low" },
    { value = 2, label = "High", terminate = true },
    { value = 9, label = "Don't know", locked = true }
  ]
}`;

  it.each([
    [
      "a radio",
      'radio "Q1" {\n  prompt = "Pick"\n  choices = brands.choices\n}',
    ],
    [
      "a checkbox",
      'checkbox "Q1" {\n  prompt = "Pick"\n  choices = brands.choices\n}',
    ],
    [
      "concat",
      'checkbox "Q1" {\n  prompt = "Pick"\n  choices = concat(brands.choices, [{ value = 99, label = "None", exclusive = true, locked = true }])\n}',
    ],
    [
      "shuffle",
      'radio "Q1" {\n  prompt = "Pick"\n  choices = shuffle(brands.choices)\n}',
    ],
    [
      "a question's own lists",
      'checkbox "Q1" {\n  prompt = "Pick"\n  choices = brands.choices\n}\n' +
        'radio "Q2" {\n  prompt = "Pick"\n  choices = Q1.choices\n}\n' +
        'radio "Q3" {\n  prompt = "Pick"\n  choices = concat(Q1.shown, [{ value = 99, label = "None" }])\n}\n' +
        'radio "Q4" {\n  prompt = "Pick"\n  choices = shuffle(Q1.selected)\n}',
    ],
    [
      "grid rows",
      'radioGrid "G1" {\n  prompt = "Rate"\n  rows = brands.choices\n  columns = [{ value = 1, label = "Low" }, { value = 2, label = "High" }]\n}',
    ],
    [
      "a grid's rows and columns",
      'checkboxGrid "G1" {\n  prompt = "Rate"\n  rows = shuffle(G0.rows)\n  columns = concat(G0.columns, [{ value = 3, label = "Neither" }])\n}\n' +
        'radio "Q1" {\n  prompt = "Pick"\n  choices = G0.columns\n}',
    ],
  ])("verify cleanly through %s", async (_, consumer) => {
    expect(findings(await program(`${shared}\n${consumer}`))).toEqual([]);
  });

  it("still reject an entry whose setting has the wrong type", async () => {
    const p = await program(
      `${shared}\nradio "Q1" {\n  prompt = "Pick"\n  choices = concat(brands.choices, [{ value = 99, label = "None", when = "yes" }])\n}`,
    );
    expect(findings(p).map((f) => [f.path, f.level])).toEqual([
      ["program[4].choices.expression", "low"],
    ]);
  });
});

describe("choice question outputs", () => {
  const source = `radio "Pick" {
  prompt = "Pick"
  choices = [
    { key = "g", label = "G", choices = [{ value = 1, label = "One" }] },
    { value = "other", label = "Other", otherSpecify = true }
  ]
}
checkbox "Many" {
  prompt = "Pick several"
  choices = [{ value = true, label = "Yes" }, { value = false, label = "No" }]
}
rank "Order" {
  prompt = "Rank"
  choices = [for c in Pick.shown : c if c.value != "other"]
}`;

  it.each([
    ["Pick.value", "integer | string | null"],
    ["Pick.selected.otherText", "string | null"],
    ["Pick.shown[0].value", "integer | string"],
    ["Many.value", "Array<boolean> | null"],
    ["Many.selected[0].label", "string"],
    ["Order.value", "Array<integer | string> | null"],
    ["Order.selected[0].otherText", "string | null"],
  ])("types %s as %s", async (expression, type) => {
    const p = await program(source);
    const index = buildResourceScopes(p);
    const env = resourceTypeEnvironment(index, index.byPath.get("program[2]")!);
    expect(formatValueType(inferExpressionType(expression, env))).toBe(type);
  });

  it.each(["otherText", "optOut", "columns", "rows"])(
    "has a closed member set: %s is not a member",
    async (member) => {
      const p = await program(
        `${source}\nvar "Probe" {\n  type = "text"\n  expression = Order.${member}\n}`,
      );
      expect(
        findings(p).some((f) =>
          f.reasons.some((r) => r.includes(`does not expose ".${member}"`)),
        ),
      ).toBe(true);
    },
  );
});

describe("choice translations", () => {
  const source = `metadata {
  name = "Brands"
  locale = "en"
}
radio "Q7" {
  prompt = "Pick"
  choices = [
    { key = "domestic", label = "Domestic", choices = [{ value = 1, label = "Acme" }] },
    { value = 2, label = "Bolt" }
  ]
}
radio "Q8" {
  prompt = "Pick again"
  choices = concat(Q7.shown, [{ value = 97, label = "None of them" }, { key = "more", label = "More", choices = [{ value = 98, label = "Other \\"brand\\"" }] }])
}`;

  it("addresses a group heading by its key and a choice by its value, inside expressions too", async () => {
    const p = await program(source);
    expect(
      translatableFields(p)
        .filter((f) => f.element !== "@metadata" && f.field !== "prompt")
        .map((f) => [f.element, f.field, f.text]),
    ).toEqual([
      ["Q7", "choices.domestic.label", "Domestic"],
      ["Q7", "choices.1.label", "Acme"],
      ["Q7", "choices.2.label", "Bolt"],
      ["Q8", "choices.97.label", "None of them"],
      ["Q8", "choices.more.label", "More"],
      ["Q8", "choices.98.label", 'Other "brand"'],
    ]);
  });

  it("localizes literal labels written inside an expression and keeps it parseable", async () => {
    const p = await program(source);
    const fr = localizeProgram(p, "fr", [
      {
        locale: "fr",
        translations: {
          Q7: {
            "choices.domestic.label": "Nationales",
            "choices.1.label": "Acmé",
          },
          Q8: {
            "choices.97.label": "Aucune",
            "choices.98.label": 'Autre « marque » "x"',
          },
        },
      },
    ]);
    expect(fr[1]).toMatchObject({
      choices: {
        choices: [
          {
            key: "domestic",
            label: "Nationales",
            choices: [{ label: "Acmé" }],
          },
          { value: 2, label: "Bolt" },
        ],
      },
    });
    const q8 = fr[2] as Extract<Program[number], { kind: "radio" }>;
    if (q8.choices.kind !== "expression")
      throw new Error("expected expression");
    expect(q8.choices.expression).toContain('label = "Aucune"');
    expect(
      translatableFields(fr)
        .filter((f) => f.element === "Q8" && f.field !== "prompt")
        .map((f) => f.text),
    ).toEqual(["Aucune", "More", 'Autre « marque » "x"']);
    expect(verifyProgram(fr).lowCount).toBe(0);
  });

  it("addresses an inline terminate message under its choice, inside expressions too", async () => {
    const p = await program(`radio "Q1" {
  prompt = "Pick"
  choices = [{ value = 1, label = "Acme" }, { value = 2, label = "Bolt" }]
}
radio "Q2" {
  prompt = "Pick again"
  choices = concat(Q1.shown, [{ value = 99, label = "None", terminate = { message = "Thank you." } }])
}`);
    expect(
      translatableFields(p)
        .filter((f) => f.element === "Q2" && f.field !== "prompt")
        .map((f) => [f.field, f.text]),
    ).toEqual([
      ["choices.99.label", "None"],
      ["choices.99.terminate.message", "Thank you."],
    ]);
    const fr = localizeProgram(p, "fr", [
      {
        locale: "fr",
        translations: {
          Q2: {
            "choices.99.label": "Aucune",
            "choices.99.terminate.message": "Merci.",
          },
        },
      },
    ]);
    const q2 = fr[1] as Extract<Program[number], { kind: "radio" }>;
    expect(q2.choices).toEqual({
      kind: "expression",
      expression:
        'concat(Q1.shown, [{ value = 99, label = "Aucune", terminate = { message = "Merci." } }])',
    });
  });
});

describe("choice messages", () => {
  const source = `radio "R" {
  prompt   = "Pick one"
  choices  = [{ value = 1, label = "Yes" }, { value = 2, label = "No" }]
  messages = { required = "Please pick one." }
}
checkbox "C" {
  prompt   = "Pick some"
  choices  = [{ value = 1, label = "A" }, { value = 2, label = "B" }, { value = 3, label = "C" }]
  min      = 2
  messages = { required = "Please pick at least two.", range = "Pick two or three." }
}
rank "K" {
  prompt   = "Rank your top two"
  choices  = [{ value = 1, label = "A" }, { value = 2, label = "B" }, { value = 3, label = "C" }]
  min      = 2
  max      = 2
  messages = { range = "Rank exactly two." }
}`;

  it("reads them, verifies cleanly and round-trips them", async () => {
    const p = await program(source);
    expect(p.map((r) => (r as { messages?: unknown }).messages)).toEqual([
      { required: "Please pick one." },
      { required: "Please pick at least two.", range: "Pick two or three." },
      { range: "Rank exactly two." },
    ]);
    expect(findings(p)).toEqual([]);
    expect(await program(serializeProgramToHcl(p))).toEqual(p);
  });

  it("accept only the keys for failures the element can have", async () => {
    const issues = async (text: string) => {
      const parsed = ProgramSchema.safeParse((await compileHcl(text)).program);
      return parsed.success
        ? []
        : parsed.error.issues.map((issue) => [issue.path, issue.message]);
    };
    expect(
      await issues(
        'radio "r" {\n prompt = "R"\n choices = [{ value = 1, label = "A" }]\n messages = { range = "x" }\n}',
      ),
    ).toEqual([[[0, "messages"], 'Unrecognized key: "range"']]);
    for (const kind of ["checkbox", "rank"])
      expect(
        await issues(
          `${kind} "c" {\n prompt = "C"\n choices = [{ value = 1, label = "A" }]\n messages = { length = "x", format = "y" }\n}`,
        ),
        kind,
      ).toEqual([[[0, "messages"], 'Unrecognized keys: "format", "length"']]);
  });

  it("offers them to translators", async () => {
    const p = await program(source);
    expect(
      translatableFields(p)
        .filter((f) => f.field.startsWith("messages."))
        .map((f) => [f.element, f.field]),
    ).toEqual([
      ["R", "messages.required"],
      ["C", "messages.required"],
      ["C", "messages.range"],
      ["K", "messages.range"],
    ]);
  });
});
