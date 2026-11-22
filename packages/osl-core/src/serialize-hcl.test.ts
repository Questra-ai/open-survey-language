import { describe, expect, it } from "vitest";
import { compileHcl } from "./index.ts";
import { serializeProgramToHcl } from "./serialize-hcl.ts";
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
        as: "choice",
        body: [
          {
            kind: "text",
            name: "Q1_reason",
            prompt: "Why ${choice.label}?",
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
        randomize: "flip",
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
    expect(hcl).toContain('randomize = "flip"');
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
          '<span style="color: #c00">Look</span> ![Logo](${file("logo.png")}) Describe it.',
      },
    ];

    const hcl = serializeProgramToHcl(program);
    const parsed = await compileHcl(hcl);

    expect(hcl).toContain(
      'prompt = "<span style=\\"color: #c00\\">Look</span> ![Logo](${file("logo.png")}) Describe it."',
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

  it("round-trips allocate matrix metadata (valueRange, prefix, suffix)", async () => {
    const program: Program = [
      { kind: "metadata", name: "Allocate Metadata", locale: "en-US" },
      {
        kind: "matrix",
        name: "budget",
        prompt: "Allocate your budget",
        rows: {
          kind: "static",
          choices: [
            { value: "marketing", label: "Marketing" },
            { value: "rnd", label: "R&D" },
          ],
        },
        cols: { kind: "static", choices: [] },
        answer: {
          kind: "allocate",
          scalar: "integer",
          rowSum: { target: 100 },
          valueRange: { min: 0, max: 50 },
          prefix: "$",
          suffix: "%",
        },
      },
    ];

    const hcl = serializeProgramToHcl(program);
    const parsed = await compileHcl(hcl);

    expect(hcl).toContain("valueRange = {");
    expect(hcl).toContain('prefix = "$"');
    expect(hcl).toContain('suffix = "%"');
    expect(parsed.error).toBeUndefined();
    expect(parsed.program).toEqual(program);
  });

  it("round-trips allocate with display-only colSum (no target)", async () => {
    const hcl = `matrix "QS2" {
  prompt = "Vehicles per month"
  rows = [
    { value = 1, label = "New" },
    { value = 2, label = "Used" }
  ]
  cols = [
    { value = 1, label = "Number" }
  ]
  answer = {
    kind   = "allocate"
    scalar = "integer"
    colSum = {}
  }
}
`;
    const parsed = await compileHcl(hcl);
    expect(parsed.error).toBeUndefined();
    if (!parsed.program) throw new Error("did not compile");
    const matrix = parsed.program.find(
      (r): r is Extract<Program[number], { kind: "matrix" }> =>
        r.kind === "matrix" && r.name === "QS2",
    );
    expect(matrix?.answer).toEqual({
      kind: "allocate",
      scalar: "integer",
      colSum: {},
    });

    const serialized = serializeProgramToHcl(parsed.program);
    const reparsed = await compileHcl(serialized);
    expect(reparsed.error).toBeUndefined();
    expect(reparsed.program).toEqual(parsed.program);
  });

  it("round-trips an assign's design reference and the research questions' lists", async () => {
    const program: Program = [
      { kind: "metadata", name: "Research", locale: "en-US" },
      { kind: "table", name: "prices", from: 'Price "list".csv', sheet: "A" },
      { kind: "assign", name: "priceSets", design: "prices", when: "true" },
      {
        kind: "forEach",
        name: "priceTasks",
        over: "priceSets.tasks",
        as: "task",
        body: [
          {
            kind: "maxdiff",
            name: "Q1",
            prompt: "Most and least?",
            set: "task",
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
            profiles: "task",
            attributes: [
              {
                name: "brand",
                label: "Brand",
                levels: [
                  { value: "A", label: "Brand A" },
                  { value: "B", label: "Brand B" },
                ],
              },
            ],
            noneLabel: "None",
          },
        ],
      },
    ];

    const hcl = serializeProgramToHcl(program);
    expect(hcl).toContain("design = prices");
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
