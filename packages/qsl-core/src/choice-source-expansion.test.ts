import { describe, expect, it } from "vitest";

import {
  expandChoiceSource,
  type ChoiceComputeResource,
  type ChoiceSourceRegistry,
} from "./choice-source-expansion.ts";
import type { ChoiceListResource, MatrixResource } from "./types.ts";
import {
  applyLiteralOrderFrom,
  parseLiteralOrderFromValues,
  reorderChoicesByValues,
  resolveFromSelectionsOrder,
} from "./selection-order.ts";

function registry(
  inputs: ChoiceSourceRegistry["choiceInputs"] = new Map(),
  computes: ChoiceSourceRegistry["choiceComputes"] = new Map(),
): ChoiceSourceRegistry {
  return {
    choiceInputs: inputs,
    choiceLists: new Map(),
    choiceComputes: computes,
    matrices: new Map(),
  };
}

describe("resolveFromSelectionsOrder", () => {
  it("defaults to docOrder", () => {
    expect(
      resolveFromSelectionsOrder({
        kind: "fromSelections",
        sourceName: "Q1",
      }),
    ).toBe("docOrder");
  });

  it("reads root order and align.order", () => {
    expect(
      resolveFromSelectionsOrder({
        kind: "fromSelections",
        sourceName: "Q1",
        order: "sourceOrder",
      }),
    ).toBe("sourceOrder");
    expect(
      resolveFromSelectionsOrder({
        kind: "fromSelections",
        sourceName: "Q1",
        align: { order: "random" },
      }),
    ).toBe("random");
  });
});

describe("expandChoiceSource fromSelections order routing", () => {
  const ctx = registry(
    new Map([
      [
        "Q1",
        {
          kind: "manyOf",
          name: "Q1",
          prompt: "Pick",
          choices: {
            kind: "static",
            choices: [
              { value: "a", label: "A" },
              { value: "b", label: "B" },
            ],
          },
        },
      ],
    ]),
  );

  it("returns carryForward for sourceOrder without materializing choices", () => {
    expect(
      expandChoiceSource(
        {
          kind: "fromSelections",
          sourceName: "Q1",
          order: "sourceOrder",
        },
        ctx,
      ),
    ).toEqual({
      kind: "carryForward",
      sourceName: "Q1",
      order: "sourceOrder",
    });
  });

  it("expands static choices for docOrder", () => {
    const result = expandChoiceSource(
      { kind: "fromSelections", sourceName: "Q1" },
      ctx,
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices).toHaveLength(2);
    expect(result.choices[0]?.showIf).toBe('contains(Q1, "a")');
  });

  it("expands static choices for random", () => {
    const result = expandChoiceSource(
      {
        kind: "fromSelections",
        sourceName: "Q1",
        order: "random",
      },
      ctx,
    );
    expect(result.kind).toBe("static");
  });
});

describe("expandChoiceSource expression over choice-backed compute", () => {
  const q92Item: ChoiceComputeResource = {
    kind: "compute",
    name: "Q92_ITEM",
    type: "multi",
    choices: {
      kind: "static",
      choices: [
        { value: 1, label: "Device promo", when: "Q91.value == 1" },
        { value: 8, label: "Coverage issue", when: "Q1H.value == 1" },
      ],
    },
  };

  const ctx = registry(new Map(), new Map([["Q92_ITEM", q92Item]]));

  it("expands identity list comprehensions over a compute ident", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression: "[for c in Q92_ITEM : c]",
      },
      ctx,
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices).toHaveLength(2);
    expect(result.choices[0]?.showIf).toBe("contains(Q92_ITEM, 1)");
    expect(result.choices[1]?.showIf).toBe("contains(Q92_ITEM, 8)");
  });

  it("expands fromSelections over a choice-backed compute", () => {
    const result = expandChoiceSource(
      {
        kind: "fromSelections",
        sourceName: "Q92_ITEM",
        order: "random",
      },
      ctx,
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices[0]?.showIf).toContain("contains(Q92_ITEM, 1)");
  });
});

describe("expandChoiceSource matrix row provenance", () => {
  it("retains the producer for filtered M.rows comprehensions", () => {
    const matrix: MatrixResource = {
      kind: "matrix",
      name: "Q48",
      prompt: "Visit?",
      rows: {
        kind: "static",
        choices: [
          { value: 1, label: "Dining" },
          { value: 2, label: "Entertainment" },
        ],
      },
      cols: {
        kind: "static",
        choices: [{ value: 2, label: "Yes" }],
      },
      answer: { kind: "pickOne" },
    };
    const ctx: ChoiceSourceRegistry = {
      ...registry(),
      matrices: new Map([["Q48", matrix]]),
    };

    const result = expandChoiceSource(
      {
        kind: "expression",
        expression: "[for r in Q48.rows : r if Q48.value[r.value] == 2]",
      },
      ctx,
    );

    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.sourceOrder).toEqual({ sourceName: "Q48" });
    expect(result.choices[0]?.showIf).toBe("Q48.value[1] == 2");
  });
});

describe("expandChoiceSource conditional (ternary) expression", () => {
  function listRegistry(): ChoiceSourceRegistry {
    const regionsA: ChoiceListResource = {
      kind: "choiceList",
      name: "regionsA",
      choices: [
        { value: 1, label: "A-1" },
        { value: 2, label: "A-2" },
      ],
    };
    const regionsB: ChoiceListResource = {
      kind: "choiceList",
      name: "regionsB",
      choices: [{ value: 1, label: "B-1" }],
    };
    return {
      choiceInputs: new Map(),
      choiceLists: new Map([
        ["regionsA", regionsA],
        ["regionsB", regionsB],
      ]),
      choiceComputes: new Map(),
      matrices: new Map(),
    };
  }

  it("flattens branches into a guarded exhaustive list", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression:
          "D1.value == 1 ? regionsA.choices : D1.value == 2 ? regionsB.choices : []",
      },
      listRegistry(),
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices).toHaveLength(3);
    expect(result.choices[0]).toMatchObject({
      value: 1,
      label: "A-1",
      showIf: "(D1.value == 1)",
    });
    expect(result.choices[2]).toMatchObject({
      value: 1,
      label: "B-1",
      showIf: "!(D1.value == 1) && (D1.value == 2)",
    });
  });

  it("merges branch guard with an existing choice showIf", () => {
    const ctx = listRegistry();
    const list = ctx.choiceLists.get("regionsA")!;
    (list.choices[0] as { showIf?: string }).showIf = "foo == 1";
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression: "D1.value == 1 ? regionsA.choices : []",
      },
      ctx,
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices[0]?.showIf).toBe("(foo == 1) && ((D1.value == 1))");
  });

  it("marks unsupported when a branch is not a finite known source", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression: "D1.value == 1 ? unknownList.choices : []",
      },
      listRegistry(),
    );
    expect(result.kind).toBe("unsupported");
  });
});

describe("expandChoiceSource flatten of piped selections + static choices", () => {
  const ctx = registry(
    new Map([
      [
        "Q1",
        {
          kind: "manyOf",
          name: "Q1",
          prompt: "Brands heard of",
          choices: {
            kind: "static",
            choices: [
              { value: 1, label: "Chobani" },
              { value: 2, label: "Yoplait" },
              { value: 11, label: "Other (specify)", otherSpecify: {} },
            ],
          },
        },
      ],
    ]),
  );

  it("concatenates filtered selections with appended static choices", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression: `flatten([
          [for c in Q1.selected : c if c.value != 11],
          [{ value = 11, label = "Store Brand/Private Label" }]
        ])`,
      },
      ctx,
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices.map((c) => c.value)).toEqual([1, 2, 11]);
    expect(result.choices.map((c) => c.label)).toEqual([
      "Chobani",
      "Yoplait",
      "Store Brand/Private Label",
    ]);
    expect(result.choices[0]?.showIf).toBe("contains(Q1, 1)");
    expect(result.choices[1]?.showIf).toBe("contains(Q1, 2)");
    expect(result.choices[2]?.showIf).toBeUndefined();
  });

  it("prepends static choices before piped selections", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression: `flatten([
          [{ value = 0, label = "All of the above", exclusive = true }],
          [for c in Q1.selected : c]
        ])`,
      },
      ctx,
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices.map((c) => c.value)).toEqual([0, 1, 2, 11]);
    expect(result.choices[0]).toMatchObject({
      label: "All of the above",
      exclusive: true,
    });
    expect(result.choices[0]?.showIf).toBeUndefined();
    expect(result.choices[1]?.showIf).toBe("contains(Q1, 1)");
  });

  it("drops choices excluded by a constant-folded filter", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression: "[for c in Q1.selected : c if c.value != 11]",
      },
      ctx,
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices.map((c) => c.value)).toEqual([1, 2]);
  });

  it("drops choices excluded by a constant-folded contains filter", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression: "[for c in Q1.selected : c if !contains([11], c.value)]",
      },
      ctx,
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices.map((c) => c.value)).toEqual([1, 2]);
    expect(result.choices.every((c) => c.showIf?.includes("contains(Q1"))).toBe(
      true,
    );
  });
});

describe("mapped finite selections", () => {
  it("maps codes, retains selection guards, and combines duplicate codes", () => {
    const ctx = registry(
      new Map([
        [
          "S8",
          {
            kind: "manyOf",
            name: "S8",
            prompt: "Cards",
            choices: {
              kind: "static",
              choices: [
                { value: 13, label: "AAA Daily Card" },
                { value: 14, label: "AAA Travel Card" },
              ],
            },
          },
        ],
        [
          "S9",
          {
            kind: "manyOf",
            name: "S9",
            prompt: "AAA Cards",
            choices: {
              kind: "static",
              choices: [
                { value: 1, label: "AAA Daily Advantage Visa" },
                { value: 2, label: "AAA Travel Advantage Visa" },
                { value: 3, label: "Other" },
              ],
            },
          },
        ],
      ]),
    );
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression:
          "flatten([S8.selected, [for c in S9.selected : { value = c.value == 1 ? 13 : 14, label = c.label } if contains([1, 2], c.value) && !contains(S8.value, c.value == 1 ? 13 : 14)]])",
      },
      ctx,
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices.map((choice) => choice.value)).toEqual([
      13, 14, 13, 14,
    ]);
    expect(result.choices.map((choice) => choice.label)).toEqual([
      "AAA Daily Card",
      "AAA Travel Card",
      "AAA Daily Advantage Visa",
      "AAA Travel Advantage Visa",
    ]);
    expect(result.choices[0]?.showIf).toContain("contains(S8, 13)");
    expect(result.choices[2]?.showIf).toContain("contains(S9, 1)");
    expect(result.choices[3]?.showIf).toContain("contains(S9, 2)");
  });
});

describe("Choice-array compute aliases", () => {
  const ctx: ChoiceSourceRegistry = {
    ...registry(),
    computes: new Map([
      [
        "Choices",
        {
          kind: "compute",
          name: "Choices",
          type: "array",
          expression:
            '[for code in [1, 2] : { value = code, label = "Option ${code}" } if code <= Q1.value]',
        },
      ],
      [
        "Alias",
        {
          kind: "compute",
          name: "Alias",
          type: "array",
          expression: "Choices.value",
        },
      ],
      [
        "Wrapped",
        {
          kind: "compute",
          name: "Wrapped",
          type: "array",
          expression:
            'flatten([Alias.value, [{ value = 99, label = "None", exclusive = true }]])',
        },
      ],
    ]),
  };

  it.each(["Choices", "Choices.value", "Alias", "Alias.value"])(
    "expands %s with labels and respondent-dependent conditions intact",
    (expression) => {
      expect(
        expandChoiceSource({ kind: "expression", expression }, ctx),
      ).toEqual({
        kind: "static",
        choices: [
          { value: 1, label: "Option 1", showIf: "1 <= Q1.value" },
          { value: 2, label: "Option 2", showIf: "2 <= Q1.value" },
        ],
      });
    },
  );

  it("expands nested aliases used by filtered consumers", () => {
    expect(
      expandChoiceSource(
        {
          kind: "expression",
          expression: "[for c in Wrapped.value : c if c.value != 2]",
        },
        ctx,
      ),
    ).toEqual({
      kind: "static",
      choices: [
        { value: 1, label: "Option 1", showIf: "1 <= Q1.value" },
        { value: 99, label: "None", exclusive: true },
      ],
    });
  });

  it.each([
    "Unknown.value",
    "stateDropdownList()",
    "Broken",
    "Broken.value",
    "Indirect.value",
  ])("rejects unresolved or cyclic aliases: %s", (expression) => {
    const broken: ChoiceSourceRegistry = {
      ...registry(),
      computes: new Map([
        [
          "Broken",
          { kind: "compute", name: "Broken", type: "array", expression },
        ],
        [
          "Indirect",
          {
            kind: "compute",
            name: "Indirect",
            type: "array",
            expression: "Broken.value",
          },
        ],
      ]),
    };
    expect(
      expandChoiceSource(
        {
          kind: "expression",
          expression: "Broken.value",
        },
        broken,
      ).kind,
    ).toBe("unsupported");
  });
});

describe("list comprehensions over a literal list", () => {
  const expand = (expression: string) =>
    expandChoiceSource({ kind: "expression", expression }, registry());

  it('maps literal values to choices and resolves "${y}" labels', () => {
    const result = expand(
      'flatten([[for y in [2010, 2009, 1935] : { value = y, label = "${y}" }], [{ value = 1934, label = "Before 1935" }]])',
    );
    expect(result).toEqual({
      kind: "static",
      choices: [
        { value: 2010, label: "2010" },
        { value: 2009, label: "2009" },
        { value: 1935, label: "1935" },
        { value: 1934, label: "Before 1935" },
      ],
    });
  });

  it("maps negative integer and decimal literals to values and labels", () => {
    expect(
      expand('[for y in [-1, -0.5, 0, 1] : { value = y, label = "${y}" }]'),
    ).toEqual({
      kind: "static",
      choices: [
        { value: -1, label: "-1" },
        { value: -0.5, label: "-0.5" },
        { value: 0, label: "0" },
        { value: 1, label: "1" },
      ],
    });
  });

  it("expands negative literals from array computes with membership guards", () => {
    const ctx: ChoiceSourceRegistry = {
      ...registry(),
      computes: new Map([
        [
          "Codes",
          {
            kind: "compute",
            name: "Codes",
            type: "array",
            expression: "[for y in [-1, 0, 1] : y if y <= Q1.value]",
          },
        ],
      ]),
    };
    expect(
      expandChoiceSource(
        {
          kind: "expression",
          expression: '[for y in Codes.value : { value = y, label = "${y}" }]',
        },
        ctx,
      ),
    ).toEqual({
      kind: "static",
      choices: [
        { value: -1, label: "-1", showIf: "contains(Codes.value, -1)" },
        { value: 0, label: "0", showIf: "contains(Codes.value, 0)" },
        { value: 1, label: "1", showIf: "contains(Codes.value, 1)" },
      ],
    });
  });

  it.each(["-Q1.value", '-"1"', "!1"])(
    "rejects non-numeric-literal unary source %s",
    (value) => {
      expect(
        expand(`[for y in [${value}, 0] : { value = y, label = "\${y}" }]`)
          .kind,
      ).toBe("unsupported");
    },
  );

  it("folds template labels and keeps unrelated pipes", () => {
    const result = expand(
      '[for y in ["a", "b"] : { value = y, label = `Option ${y}` }]',
    );
    expect(
      result.kind === "static" && result.choices.map((c) => c.label),
    ).toEqual(["Option a", "Option b"]);
    const piped = expand(
      '[for y in [1] : { value = y, label = "${y} for ${Q1.label}" }]',
    );
    expect(piped.kind === "static" && piped.choices[0]?.label).toBe(
      "1 for ${Q1.label}",
    );
  });

  it("folds literal filters and guards respondent-dependent ones", () => {
    const folded = expand(
      '[for y in [1, 2, 3] : { value = y, label = "${y}" } if y != 2]',
    );
    expect(folded.kind === "static" && folded.choices).toEqual([
      { value: 1, label: "1" },
      { value: 3, label: "3" },
    ]);
    const guarded = expand(
      '[for y in [1, 2] : { value = y, label = "${y}" } if y <= Q1.value]',
    );
    expect(
      guarded.kind === "static" && guarded.choices.map((c) => c.showIf),
    ).toEqual(["1 <= Q1.value", "2 <= Q1.value"]);
  });

  it("still rejects respondent-dependent lists and bare value arrays", () => {
    expect(
      expand('[for code in Owned.value : { value = code, label = "${code}" }]')
        .kind,
    ).toBe("unsupported");
    expect(expand("[1, 2, 3]").kind).toBe("unsupported");
  });
});

describe("expandChoiceSource except()", () => {
  const ctx = registry(
    new Map([
      [
        "Q1",
        {
          kind: "manyOf",
          name: "Q1",
          prompt: "Pick",
          choices: {
            kind: "static",
            choices: [
              { value: 1, label: "A" },
              { value: 2, label: "B" },
              { value: 99, label: "None", exclusive: true },
            ],
          },
        },
      ],
    ]),
  );

  it("strips a single sentinel value from selected choices", () => {
    const result = expandChoiceSource(
      { kind: "expression", expression: "except(Q1.selected, 99)" },
      ctx,
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices.map((c) => c.value)).toEqual([1, 2]);
    expect(result.choices[0]?.showIf).toBe("contains(Q1, 1)");
  });

  it("strips multiple sentinel values", () => {
    const result = expandChoiceSource(
      { kind: "expression", expression: "except(Q1.selected, [1, 99])" },
      ctx,
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices.map((c) => c.value)).toEqual([2]);
  });

  it("works inside flatten with appended static choices", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression: `flatten([
          except(Q1.selected, 99),
          [{ value = 100, label = "Something else", otherSpecify = true }]
        ])`,
      },
      ctx,
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices.map((c) => c.value)).toEqual([1, 2, 100]);
    expect(result.choices[2]).toMatchObject({
      label: "Something else",
      otherSpecify: {},
    });
  });
});

describe("expandChoiceSource inline choice object flags", () => {
  it("preserves otherSpecify and terminate shorthands", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression: `[{
          value = 1,
          label = "Other",
          otherSpecify = true,
          terminate = "TermOther",
          exclusive = true,
          lockPosition = true
        }]`,
      },
      registry(),
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices[0]).toEqual({
      value: 1,
      label: "Other",
      otherSpecify: {},
      terminate: { code: "TermOther" },
      exclusive: true,
      lockPosition: true,
    });
  });

  it("preserves otherSpecify prompt and terminate object forms", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression: `[{
          value = 1,
          label = "Other",
          otherSpecify = { prompt = "Please specify", required = true },
          terminate = { code = "TermX", message = "Done" }
        }]`,
      },
      registry(),
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices[0]).toEqual({
      value: 1,
      label: "Other",
      otherSpecify: { prompt: "Please specify", required: true },
      terminate: { code: "TermX", message: "Done" },
    });
  });
});

describe("expandChoiceSource ternary with listComp / literal branches", () => {
  const ctx = registry(
    new Map([
      [
        "Q1",
        {
          kind: "manyOf",
          name: "Q1",
          prompt: "Pick",
          choices: {
            kind: "static",
            choices: [
              { value: 1, label: "A" },
              { value: 2, label: "B" },
            ],
          },
        },
      ],
    ]),
  );

  it("guards listComp and literal branches", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression:
          'D1.value == 1 ? [for c in Q1.selected : c] : [{ value = 9, label = "Fallback" }]',
      },
      ctx,
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices.map((c) => c.value)).toEqual([1, 2, 9]);
    expect(result.choices[0]?.showIf).toBe(
      "(contains(Q1, 1)) && ((D1.value == 1))",
    );
    expect(result.choices[2]?.showIf).toBe("!(D1.value == 1)");
  });
});

describe("orderFrom helpers", () => {
  it("parses literal arrays", () => {
    expect(parseLiteralOrderFromValues("[3, 1, 2]")).toEqual([3, 1, 2]);
    expect(parseLiteralOrderFromValues("Q1.selected")).toBeUndefined();
  });

  it("reorders choices by value list", () => {
    const choices = [
      { value: 1, label: "One" },
      { value: 2, label: "Two" },
      { value: 3, label: "Three" },
    ];
    expect(reorderChoicesByValues(choices, [3, 1]).map((c) => c.value)).toEqual(
      [3, 1, 2],
    );
  });

  it("applyLiteralOrderFrom applies input.orderFrom", () => {
    const choices = [
      { value: 1, label: "One" },
      { value: 2, label: "Two" },
    ];
    expect(
      applyLiteralOrderFrom(choices, { orderFrom: "[2, 1]" }).map(
        (c) => c.value,
      ),
    ).toEqual([2, 1]);
  });
});

describe("nested sampled choice arrays", () => {
  it("expands sampled candidates at nested expression depths and conditional array elements", () => {
    const ctx = registry();
    ctx.samples = new Map([
      [
        "Options",
        {
          kind: "sample",
          name: "Options",
          items: [
            { value: "a", label: "A" },
            { value: "b", label: "B" },
          ],
          pickN: 1,
          rounds: 1,
          strategy: { algorithm: "random" },
        },
      ],
    ]);
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression:
          'flatten([flatten(Options.assigned), [flag ? { value = "c", label = "C" } : { value = "d", label = "D" }]])',
      },
      ctx,
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") throw new Error("Expected finite source");
    expect(result.choices.map((c) => c.value)).toEqual(["a", "b", "c", "d"]);
    expect(result.choices[0]?.showIf).toContain("flatten(Options.assigned)");
    expect(result.choices[2]?.showIf).toContain("(flag)");
    expect(result.choices[3]?.showIf).toContain("!(flag)");
  });
});
