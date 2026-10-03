import { describe, expect, it } from "vitest";
import { compileHcl } from "./index.ts";
import { serializeProgramToHcl } from "./serialize-hcl.ts";
import type { Program } from "./types.ts";
import { verifyProgram } from "./verifier.ts";

describe("serializeProgramToHcl", () => {
  it("round-trips the dedicated `optional` flag on inputs", async () => {
    const hcl = `scalar "C4a" {
  prompt   = "Who are the main NHL players that you follow?"
  scalar   = "text"
  optional = true
}

scalar "C4b" {
  prompt = "Required by default"
  scalar = "text"
}`;
    const parsed = await compileHcl(hcl);
    expect(parsed.error).toBeUndefined();
    if (!parsed.program) throw new Error("did not compile");

    const c4a = parsed.program.find(
      (r): r is Extract<Program[number], { kind: "scalar" }> =>
        r.kind === "scalar" && r.name === "C4a",
    );
    const c4b = parsed.program.find(
      (r): r is Extract<Program[number], { kind: "scalar" }> =>
        r.kind === "scalar" && r.name === "C4b",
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

  it("round-trips minDwellSeconds on present resources", async () => {
    const hcl = `present "concept" {
  section         = "main"
  page            = "concept"
  minDwellSeconds = 10
  content         = "<p>Read carefully.</p>"
}
`;
    const parsed = await compileHcl(hcl);
    expect(parsed.error).toBeUndefined();
    if (!parsed.program) throw new Error("did not compile");

    const serialized = serializeProgramToHcl(parsed.program);
    expect(serialized).toContain("minDwellSeconds = 10");
    const reparsed = await compileHcl(serialized);
    expect(reparsed.error).toBeUndefined();
    expect(reparsed.program).toEqual(parsed.program);
  });

  it("round-trips entryTrace on open-end scalars", async () => {
    const hcl = `scalar "QC1" {
  scalar     = "paragraph"
  prompt     = "Describe…"
  entryTrace = true
}

scalar "QC3" {
  scalar     = "paragraph"
  prompt     = "…"
  entryTrace = { intervalSeconds = 0.5 }
}
`;
    const parsed = await compileHcl(hcl);
    expect(parsed.error).toBeUndefined();
    if (!parsed.program) throw new Error("did not compile");

    const serialized = serializeProgramToHcl(parsed.program);
    expect(serialized).toContain("intervalSeconds");
    const reparsed = await compileHcl(serialized);
    expect(reparsed.error).toBeUndefined();
    expect(reparsed.program).toEqual(parsed.program);
  });

  it("serializes quota bucket blocks and nested forEach bodies", async () => {
    const program: Program = [
      { kind: "metadata", name: "Loop Example", locale: "en-US" },
      {
        kind: "oneOf",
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
      {
        kind: "quota",
        name: "sampleCells",
        buckets: [
          { name: "alpha", when: "Q1 == 1", target: 100 },
          { name: "beta", when: "Q1 == 2", target: 100 },
        ],
      },
      {
        kind: "forEach",
        name: "loopedFollowups",
        over: "Q1.selected",
        as: "choice",
        body: [
          {
            kind: "scalar",
            name: "Q1_reason",
            prompt: "Why ${choice.label}?",
            scalar: "text",
          },
        ],
      },
      {
        kind: "scalar",
        name: "Q2",
        prompt: "How many?",
        scalar: "number",
        input: { orderFrom: "Q1.selected" },
        validation: [{ kind: "min", value: "Q1.value" }],
      },
      {
        kind: "maxdiffPick",
        name: "Q3",
        prompt: "Choose best and worst",
        items: "choiceSet",
        leftLabel: "Best",
        rightLabel: "Worst",
      },
    ];

    const hcl = serializeProgramToHcl(program);
    const parsed = await compileHcl(hcl);

    expect(hcl).toContain('bucket "alpha"');
    expect(hcl).toContain('forEach "loopedFollowups"');
    expect(hcl).toContain('scalar "Q1_reason"');
    expect(hcl).toContain("orderFrom = Q1.selected");
    expect(hcl).toContain("items = choiceSet");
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
        separator: "segment",
        body: [
          {
            kind: "manyOf",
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
            kind: "manyOf",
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
    expect(hcl).toContain('manyOf "Q18"');
    expect(hcl).toContain('manyOf "Q19"');
    expect(parsed.error).toBeUndefined();
    expect(parsed.program).toEqual(program);
  });

  it("preserves quoted string literals inside content template slots", async () => {
    const program: Program = [
      { kind: "metadata", name: "Template Quotes", locale: "en-US" },
      {
        kind: "oneOf",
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
        kind: "scalar",
        name: "NP3",
        prompt: 'Does this match ${NP3B.value == "iPhone"}?',
        scalar: "text",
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
        kind: "image",
        name: "logo",
        source: { kind: "url", url: "https://example.com/logo.png" },
        mimeType: "image/png",
        alt: "Logo",
      },
      {
        kind: "scalar",
        name: "Q1",
        prompt: '<img src="${logo.source}" alt="${logo.alt}"> Describe it.',
        scalar: "paragraph",
      },
    ];

    const hcl = serializeProgramToHcl(program);
    const parsed = await compileHcl(hcl);

    expect(hcl).toContain(
      'prompt = "<img src=\\"${logo.source}\\" alt=\\"${logo.alt}\\"> Describe it."',
    );
    expect(parsed.error).toBeUndefined();
    expect(parsed.program).toEqual(program);
  });

  it("escapes literal newlines in quoted string values", async () => {
    const program: Program = [
      { kind: "metadata", name: "Multiline Content", locale: "en-US" },
      {
        kind: "scalar",
        name: "Q1",
        prompt: "First line\nSecond line",
        scalar: "paragraph",
      },
    ];

    const hcl = serializeProgramToHcl(program);
    const parsed = await compileHcl(hcl);

    expect(hcl).toContain('prompt = "First line\\nSecond line"');
    expect(parsed.error).toBeUndefined();
    expect(parsed.program).toEqual(program);
  });

  it("round-trips cardSort resources and verifies cards/categories access", async () => {
    const program: Program = [
      {
        kind: "cardSort",
        name: "snackSort",
        prompt: "Sort these snacks",
        cards: {
          kind: "static",
          choices: [
            { value: "apple", label: "Apple" },
            { value: "chips", label: "Potato Chips" },
          ],
        },
        categories: {
          kind: "static",
          choices: [
            { value: "healthy", label: "Healthy" },
            { value: "indulgent", label: "Indulgent" },
          ],
        },
        answer: { kind: "assignOne" },
        perCategory: { min: 1, max: 1 },
        unassignedLabel: "Drag the items below",
        cardColumns: 2,
      },
      {
        kind: "compute",
        name: "healthyCards",
        type: "array",
        expression:
          '[for card in snackSort.cards : card if snackSort.value[card.value] == "healthy"]',
      },
    ];

    const hcl = serializeProgramToHcl(program);
    const parsed = await compileHcl(hcl);
    const verified = verifyProgram(program);

    expect(hcl).toContain('cardSort "snackSort"');
    expect(hcl).toContain("perCategory");
    expect(hcl).toContain("answer = {");
    expect(hcl).toContain('kind = "assignOne"');
    expect(parsed.error).toBeUndefined();
    expect(parsed.program).toEqual(program);
    expect(verified.triage).toEqual([]);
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
  rows = {
    kind = "static"
    choices = [
      { value = 1, label = "New" },
      { value = 2, label = "Used" }
    ]
  }
  cols = {
    kind = "static"
    choices = [
      { value = 1, label = "Number" }
    ]
  }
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

  it("round-trips cross versionAssignment when set and omits when absent", async () => {
    const withQuota: Program = [
      { kind: "metadata", name: "CBC", locale: "en-US" },
      {
        kind: "cross",
        name: "design",
        conceptsPerTask: 2,
        tasksPerVersion: 4,
        versions: 50,
        strategy: { algorithm: "random" },
        versionAssignment: "quota",
        attributes: [
          {
            name: "color",
            levels: [{ value: "red" }, { value: "blue" }],
          },
          {
            name: "size",
            levels: [{ value: "s" }, { value: "l" }],
          },
        ],
      },
    ];

    const hcl = serializeProgramToHcl(withQuota);
    expect(hcl).toContain('versionAssignment = "quota"');
    expect(hcl).toContain("conceptsPerTask = 2");
    expect(hcl).toContain("tasksPerVersion = 4");
    expect(hcl).toContain("versions = 50");
    expect(hcl).toContain('algorithm = "random"');
    const parsed = await compileHcl(hcl);
    expect(parsed.error).toBeUndefined();
    expect(parsed.program).toEqual(withQuota);

    const without: Program = [
      { kind: "metadata", name: "CBC", locale: "en-US" },
      {
        kind: "cross",
        name: "design",
        conceptsPerTask: 2,
        tasksPerVersion: 4,
        versions: 50,
        strategy: { algorithm: "random" },
        attributes: [
          {
            name: "color",
            levels: [{ value: "red" }, { value: "blue" }],
          },
          {
            name: "size",
            levels: [{ value: "s" }, { value: "l" }],
          },
        ],
      },
    ];
    const hclOmit = serializeProgramToHcl(without);
    expect(hclOmit).not.toContain("versionAssignment");
    const reparsed = await compileHcl(hclOmit);
    expect(reparsed.error).toBeUndefined();
    expect(reparsed.program).toEqual(without);
  });

  it("round-trips cross import mode with designFile as a bare identifier", async () => {
    const program: Program = [
      { kind: "metadata", name: "CBC", locale: "en-US" },
      {
        kind: "file",
        name: "pricingCbcDesign",
        source: { kind: "questra", fileId: "pricing-cbc.csv" },
        mimeType: "text/csv",
      },
      {
        kind: "cross",
        name: "pricingDesign",
        designFile: "pricingCbcDesign",
        conceptsPerTask: 2,
        tasksPerVersion: 8,
        versions: 50,
        versionAssignment: "leastFill",
        attributes: [
          {
            name: "brand",
            levels: [
              { value: "A", label: "Brand A" },
              { value: "B", label: "Brand B" },
            ],
          },
          {
            name: "price",
            levels: [
              { value: "low", label: "$9.99" },
              { value: "high", label: "$14.99" },
            ],
          },
        ],
      },
    ];

    const hcl = serializeProgramToHcl(program);
    expect(hcl).toContain("designFile = pricingCbcDesign");
    expect(hcl).toContain("conceptsPerTask = 2");
    expect(hcl).not.toContain("strategy");
    const parsed = await compileHcl(hcl);
    expect(parsed.error).toBeUndefined();
    expect(parsed.program).toEqual(program);
  });

  it("round-trips textHighlight with kind=text tokens and colored markers", async () => {
    const program: Program = [
      {
        kind: "textHighlight",
        name: "Q4",
        prompt: "Please review the concept below.",
        instructions:
          "Highlight text that is Positive in green and Negative in red.",
        tokens: {
          kind: "text",
          text: "Brand X delivers great value for families.",
        },
        markers: [
          { value: 1, label: "Positive", color: "#39B54A" },
          { value: 2, label: "Negative", color: "#ED1C24" },
        ],
        minHighlights: 1,
        maxHighlights: 20,
      },
    ];

    const hcl = serializeProgramToHcl(program);
    expect(hcl).toContain('textHighlight "Q4"');
    expect(hcl).toContain('kind = "text"');
    expect(hcl).toContain('color = "#39B54A"');
    const parsed = await compileHcl(hcl);
    expect(parsed.error).toBeUndefined();
    expect(parsed.program).toEqual(program);

    const verified = verifyProgram(program);
    expect(verified.triage.filter((t) => t.level === "medium")).toEqual([]);
  });
});
