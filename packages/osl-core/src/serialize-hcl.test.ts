import { describe, expect, it } from "vitest";
import { compileHcl } from "./index.ts";
import { serializeProgramToHcl } from "./serialize-hcl.ts";
import { literalExpressionValue } from "./shared/expression-result.ts";
import type { Program } from "./types.ts";
import { verifyProgram } from "./verifier.ts";

describe("serializeProgramToHcl", () => {
  it("round-trips the dedicated `optional` flag on inputs", async () => {
    const hcl = `text "C4a" {
  prompt   = "Who are the main NHL players that you follow?"
  optional = true
}

text "C4b" {
  prompt = "Required by default"
}`;
    const parsed = await compileHcl(hcl);
    expect(parsed.error).toBeUndefined();
    if (!parsed.program) throw new Error("did not compile");

    const c4a = parsed.program.find(
      (r): r is Extract<Program[number], { kind: "text" }> =>
        r.kind === "text" && r.name === "C4a",
    );
    const c4b = parsed.program.find(
      (r): r is Extract<Program[number], { kind: "text" }> =>
        r.kind === "text" && r.name === "C4b",
    );
    expect(c4a?.optional).toBe(true);
    // Required is the default — `optional` is absent, not `false`.
    expect(c4b?.optional).toBeUndefined();

    const serialized = serializeProgramToHcl(parsed.program);
    expect(serialized).toContain("optional = true");
    const reparsed = await compileHcl(serialized);
    expect(reparsed.error).toBeUndefined();
    expect(reparsed.program).toEqual(parsed.program);
  });

  it("serializes quota cells, references and nested forEach bodies", async () => {
    const program: Program = [
      { kind: "metadata", name: "Loop Example", locale: "en-US" },
      {
        kind: "radio",
        name: "Q1",
        prompt: "Pick one",
        choices: {
          kind: "static",
          choices: [
            { value: 1, label: "Alpha" },
            { value: 2, label: "Beta" },
          ],
        },
      },
      { kind: "outcome", name: "full", disposition: "overQuota" },
      {
        kind: "quota",
        name: "sampleCells",
        method: "leastFill",
        outcome: "full",
        cells: [
          { name: "alpha", when: "Q1 == 1", limit: 100 },
          { name: "beta", when: "Q1 == 2", limit: 100 },
        ],
      },
      { kind: "skip", name: "jump", when: "sampleCells.alpha.full", to: "Q2" },
      {
        kind: "terminate",
        name: "stop",
        when: "Q1.value == 2",
        outcome: "full",
        message: "Thank you.",
      },
      {
        kind: "forEach",
        name: "loopedFollowups",
        over: "Q1.selected",
        body: [
          {
            kind: "text",
            name: "Q1_reason",
            prompt: "Why ${loopedFollowups.item.label}?",
          },
        ],
      },
      {
        kind: "number",
        name: "Q2",
        prompt: "How many?",
        validation: [{ expression: "Q2.value >= Q1.value" }],
      },
      {
        kind: "maxdiff",
        name: "Q3",
        prompt: "Choose best and worst",
        set: "choiceSet",
        items: { kind: "expression", expression: "claims.choices" },
        mostLabel: "Best",
        leastLabel: "Worst",
      },
    ];

    const hcl = serializeProgramToHcl(program);
    const parsed = await compileHcl(hcl);

    expect(hcl).toContain('cell "alpha"');
    expect(hcl).toContain("outcome = full");
    expect(hcl).toContain("to = Q2");
    expect(hcl).toContain('forEach "loopedFollowups"');
    expect(hcl).toContain('text "Q1_reason"');
    expect(hcl).toContain("set = choiceSet");
    expect(hcl).toContain("items = claims.choices");
    expect(parsed.error).toBeUndefined();
    expect(parsed.program).toEqual(program);
  });

  it("serializes nested group bodies with randomize", async () => {
    const program: Program = [
      { kind: "metadata", name: "Group Example", locale: "en-US" },
      {
        kind: "group",
        name: "TourismBlock",
        randomize: true,
        body: [
          {
            kind: "checkbox",
            name: "Q18",
            prompt: "Benefits?",
            max: 3,
            choices: {
              kind: "static",
              choices: [
                { value: 1, label: "A" },
                { value: 2, label: "B" },
              ],
            },
          },
          {
            kind: "checkbox",
            name: "Q19",
            prompt: "Issues?",
            max: 3,
            choices: {
              kind: "static",
              choices: [
                { value: 1, label: "X" },
                { value: 2, label: "Y" },
              ],
            },
          },
        ],
      },
    ];

    const hcl = serializeProgramToHcl(program);
    const parsed = await compileHcl(hcl);

    expect(hcl).toContain('group "TourismBlock"');
    expect(hcl).toContain("randomize = true");
    expect(hcl).toContain('checkbox "Q18"');
    expect(hcl).toContain('checkbox "Q19"');
    expect(parsed.error).toBeUndefined();
    expect(parsed.program).toEqual(program);
  });

  it("preserves quoted string literals inside content template slots", async () => {
    const program: Program = [
      { kind: "metadata", name: "Template Quotes", locale: "en-US" },
      {
        kind: "radio",
        name: "NP3B",
        prompt: "Which phone type?",
        choices: {
          kind: "static",
          choices: [
            { value: 1, label: "iPhone" },
            { value: 2, label: "Samsung phone" },
          ],
        },
      },
      {
        kind: "text",
        name: "NP3",
        prompt: 'Does this match ${NP3B.value == "iPhone"}?',
      },
    ];

    const hcl = serializeProgramToHcl(program);
    const parsed = await compileHcl(hcl);

    expect(hcl).toContain(
      'prompt = "Does this match ${NP3B.value == "iPhone"}?"',
    );
    expect(parsed.error).toBeUndefined();
    expect(parsed.program).toEqual(program);
  });

  it("escapes literal HTML quotes around content template slots", async () => {
    const program: Program = [
      { kind: "metadata", name: "Template Attributes", locale: "en-US" },
      {
        kind: "text",
        name: "Q1",
        prompt:
          '<span style="color: #c00">Look</span> ![Logo](${file("logo.png").url}) Describe it.',
      },
    ];

    const hcl = serializeProgramToHcl(program);
    const parsed = await compileHcl(hcl);

    expect(hcl).toContain(
      'prompt = "<span style=\\"color: #c00\\">Look</span> ![Logo](${file("logo.png").url}) Describe it."',
    );
    expect(parsed.error).toBeUndefined();
    expect(parsed.program).toEqual(program);
  });

  it("escapes literal newlines in quoted string values", async () => {
    const program: Program = [
      { kind: "metadata", name: "Multiline Content", locale: "en-US" },
      {
        kind: "text",
        name: "Q1",
        prompt: "First line\nSecond line",
      },
    ];

    const hcl = serializeProgramToHcl(program);
    const parsed = await compileHcl(hcl);

    expect(hcl).toContain('prompt = "First line\\nSecond line"');
    expect(parsed.error).toBeUndefined();
    expect(parsed.program).toEqual(program);
  });

  it("round-trips a pick of a design's versions and the research questions' lists", async () => {
    const program: Program = [
      { kind: "metadata", name: "Research", locale: "en-US" },
      { kind: "table", name: "prices", from: 'Price "list".csv', sheet: "A" },
      {
        kind: "pick",
        name: "priceSets",
        from: "prices.versions",
        count: 1,
        method: "leastFill",
        balanceOn: ["true"],
        when: "true",
      },
      {
        kind: "forEach",
        name: "priceTasks",
        over: "priceSets.value[0].tasks",
        body: [
          {
            kind: "maxdiff",
            name: "Q1",
            prompt: "Most and least?",
            set: "priceTasks.item",
            items: {
              kind: "static",
              choices: [
                { value: 1, label: "One" },
                { value: 2, label: "Two" },
              ],
            },
            mostLabel: "Most",
            leastLabel: "Least",
          },
          {
            kind: "conjoint",
            name: "Q2",
            prompt: "Which would you choose?",
            profiles: "priceTasks.item",
            attributes: {
              kind: "static",
              choices: [
                {
                  name: "brand",
                  label: "Brand",
                  levels: {
                    kind: "static",
                    choices: [
                      { value: "A", label: "Brand A" },
                      { value: "B", label: "Brand B" },
                    ],
                  },
                },
                {
                  name: "price",
                  label: "Price",
                  levels: { kind: "expression", expression: "prices.choices" },
                },
              ],
            },
            noneLabel: "None",
          },
          {
            kind: "conjoint",
            name: "Q3",
            prompt: "And now?",
            profiles: "priceTasks.item",
            attributes: { kind: "expression", expression: "shared.value" },
          },
        ],
      },
    ];

    const hcl = serializeProgramToHcl(program);
    expect(hcl).toContain("from = prices.versions");
    expect(hcl).toContain("balanceOn = [true]");
    expect(hcl).toContain("levels = prices.choices");
    expect(hcl).toContain("attributes = shared.value");
    expect(hcl).toContain('from = file("Price \\"list\\".csv")');
    const parsed = await compileHcl(hcl);
    expect(parsed.error).toBeUndefined();
    expect(parsed.program).toEqual(program);
  });

  it("round-trips a textHighlight passage and its markers", async () => {
    const program: Program = [
      {
        kind: "textHighlight",
        name: "Q4",
        prompt: "Please review the concept below.",
        instructions:
          "Highlight text that is Positive in green and Negative in red.",
        text: "[Brand X](#brand) delivers [great value](#value) for families [see terms].",
        markers: [
          { value: 1, label: "Positive", color: "#39B54A" },
          { value: 2, label: "Negative", when: "true" },
        ],
        min: 1,
        max: 2,
      },
    ];

    const hcl = serializeProgramToHcl(program);
    expect(hcl).toContain('textHighlight "Q4"');
    expect(hcl).toContain('color = "#39B54A"');
    const parsed = await compileHcl(hcl);
    expect(parsed.error).toBeUndefined();
    expect(parsed.program).toEqual(program);
    expect(verifyProgram(program).triage).toEqual([]);
  });
});

describe("templates in expressions", () => {
  // A quoted template in an expression field is held as a template literal;
  // HCL has no backticks, so it is written back as a quoted HCL string.
  const survey = [
    'text "city" {',
    '  prompt = "Which city do you live in?"',
    "}",
    "",
    'textList "places" {',
    '  prompt     = "Which places have you visited?"',
    "  maxEntries = 3",
    '  default    = ["Near ${city.value}", "Far \\"away\\""]',
    "}",
    "",
    'text "greeting" {',
    '  prompt  = "How should we greet you?"',
    '  default = "Say \\"hi\\" in `${city.value}`\\nC:\\\\temp $${amount} 100%%{rate}"',
    "}",
    "",
  ].join("\n");

  it("writes a quoted template back as a quoted HCL string", async () => {
    const parsed = await compileHcl(survey);
    expect(parsed.error).toBeUndefined();
    const program = parsed.program!;

    const hcl = serializeProgramToHcl(program);
    expect(hcl).not.toMatch(/= \[?`/);
    expect(hcl).toContain('default = ["Near ${city.value}", "Far \\"away\\""]');
    expect(hcl).toContain(
      'default = "Say \\"hi\\" in `${city.value}`\\nC:\\\\temp $${amount} 100%%{rate}"',
    );
    const reparsed = await compileHcl(hcl);
    expect(reparsed.error).toBeUndefined();
    expect(reparsed.program).toEqual(program);
  });

  it("writes a template nested in an expression as an HCL string", async () => {
    const program: Program = [
      { kind: "text", name: "city", prompt: "Which city do you live in?" },
      {
        kind: "display",
        name: "welcome",
        content: "Welcome.",
        when: 'lower(`${city.value} town`) == "paris town"',
      },
      {
        kind: "text",
        name: "price",
        prompt: "What did it cost?",
        // A `$` right before a slot: `$${` would read as an escape.
        default: "`$${city.value} or $5`",
      },
    ];

    const hcl = serializeProgramToHcl(program);
    expect(hcl).toContain('when = lower("${city.value} town") == "paris town"');
    expect(hcl).toContain('default = "${"$"}${city.value} or $5"');
    const reparsed = await compileHcl(hcl);
    expect(reparsed.error).toBeUndefined();
    expect(verifyProgram(reparsed.program!).triage).toEqual([]);
  });
});

describe("literal text in expressions", () => {
  // A quoted string with no slot is literal text: `$${` and `%%{` in it write
  // a literal `${` and `%{`, and are written back escaped.
  const survey = [
    'text "price" {',
    '  prompt  = "What did it cost?"',
    '  default = "Costs $${amount}, 100%%{x} off"',
    "}",
    "",
    'textList "codes" {',
    '  prompt     = "Which codes did you use?"',
    "  maxEntries = 3",
    '  default    = ["$${a}", "plain", "tab\\there \\"quoted\\" C:\\\\temp \\u0008"]',
    "}",
    "",
    'text "city" {',
    '  prompt = "Which city do you live in?"',
    '  when   = price.value != "$${x}"',
    "}",
    "",
  ].join("\n");

  it("writes a slot-free string with an escape back as HCL reads it", async () => {
    const parsed = await compileHcl(survey);
    expect(parsed.error).toBeUndefined();
    const program = parsed.program!;

    const hcl = serializeProgramToHcl(program);
    expect(hcl).toContain('default = "Costs $${amount}, 100%%{x} off"');
    expect(hcl).toContain('"$${a}"');
    expect(hcl).toContain('when = price.value != "$${x}"');
    const reparsed = await compileHcl(hcl);
    expect(reparsed.error).toBeUndefined();
    expect(reparsed.program).toEqual(program);
    expect(verifyProgram(reparsed.program!).triage).toEqual([]);
  });

  it("reads a slot-free string with an escape as the text it writes", async () => {
    const parsed = await compileHcl(survey);
    const field = (name: string) =>
      (parsed.program!.find((r) => "name" in r && r.name === name) as {
        default?: string;
      })!.default!;
    expect(literalExpressionValue(field("price"))).toEqual({
      known: true,
      value: "Costs ${amount}, 100%{x} off",
    });
    expect(literalExpressionValue(field("codes"))).toEqual({
      known: true,
      value: ["${a}", "plain", 'tab\there "quoted" C:\\temp \b'],
    });
  });
});
