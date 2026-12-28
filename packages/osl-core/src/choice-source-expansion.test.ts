import { describe, expect, it } from "vitest";

import {
  expandChoiceSource,
  type ChoiceVarResource,
  type ChoiceSourceRegistry,
} from "./choice-source-expansion.ts";
import type { ChoiceListResource, RadioGridResource } from "./types.ts";

function registry(
  inputs: ChoiceSourceRegistry["choiceInputs"] = new Map(),
  varResources: ChoiceSourceRegistry["choiceVars"] = new Map(),
): ChoiceSourceRegistry {
  return {
    choiceInputs: inputs,
    choiceLists: new Map(),
    choiceVars: varResources,
    grids: new Map(),
  };
}

describe("expandChoiceSource over another question's outputs", () => {
  const ctx = registry(
    new Map([
      [
        "Q1",
        {
          kind: "checkbox",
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

  it("keeps the order Q1 was shown in for picks filtered from Q1.shown", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression: "[for c in Q1.shown : c if contains(Q1.value, c.value)]",
      },
      ctx,
    );
    expect(result).toEqual({
      kind: "static",
      sourceOrder: { sourceName: "Q1" },
      choices: [
        { value: "a", label: "A", when: 'contains(Q1.value, "a")' },
        { value: "b", label: "B", when: 'contains(Q1.value, "b")' },
      ],
    });
  });

  it("gates every possible pick for Q1.selected", () => {
    const result = expandChoiceSource(
      { kind: "expression", expression: "Q1.selected" },
      ctx,
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices).toHaveLength(2);
    expect(result.sourceOrder).toBeUndefined();
    expect(result.choices[0]).toMatchObject({
      when: 'contains(Q1.value, "a")',
    });
  });
});

describe("expandChoiceSource expression over a var with labelled values", () => {
  const q92Item: ChoiceVarResource = {
    kind: "var",
    name: "Q92_ITEM",
    expression: "concat(Q91.value == 1 ? [1] : [], Q1H.value == 1 ? [8] : [])",
    choices: [
      { value: 1, label: "Device promo" },
      { value: 8, label: "Coverage issue" },
    ],
  };

  const ctx = registry(new Map(), new Map([["Q92_ITEM", q92Item]]));

  it("expands the selected values of a var with labelled values", () => {
    const result = expandChoiceSource(
      { kind: "expression", expression: "Q92_ITEM.selected" },
      ctx,
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices[0]?.when).toContain("contains(Q92_ITEM.value, 1)");
  });
});

describe("expandChoiceSource over a grid's rows", () => {
  it("expands filtered rows in the order written, each guarded by its answer", () => {
    const grid: RadioGridResource = {
      kind: "radioGrid",
      name: "Q48",
      prompt: "Visit?",
      rows: {
        kind: "static",
        choices: [
          { value: 1, label: "Dining" },
          { value: 2, label: "Entertainment" },
        ],
      },
      columns: {
        kind: "static",
        choices: [
          { value: 1, label: "No" },
          { value: 2, label: "Yes" },
        ],
      },
    };
    const ctx: ChoiceSourceRegistry = {
      ...registry(),
      grids: new Map([["Q48", grid]]),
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
    expect(result.sourceOrder).toBeUndefined();
    expect(result.choices.map((c) => ("value" in c ? c.value : c.key))).toEqual(
      [1, 2],
    );
    expect(result.choices[0]?.when).toBe("Q48.value[1] == 2");

    const columns = expandChoiceSource(
      { kind: "expression", expression: "Q48.columns" },
      ctx,
    );
    expect(columns.kind === "static" && columns.choices.length).toBe(2);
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
      choiceVars: new Map(),
      grids: new Map(),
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
      when: "(D1.value == 1)",
    });
    expect(result.choices[2]).toMatchObject({
      value: 1,
      label: "B-1",
      when: "!(D1.value == 1) && (D1.value == 2)",
    });
  });

  it("merges branch guard with an existing choice condition", () => {
    const ctx = listRegistry();
    const list = ctx.choiceLists.get("regionsA")!;
    (list.choices[0] as { when?: string }).when = "foo == 1";
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression: "D1.value == 1 ? regionsA.choices : []",
      },
      ctx,
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices[0]?.when).toBe("(foo == 1) && ((D1.value == 1))");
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

describe("expandChoiceSource concat of piped selections + static choices", () => {
  const ctx = registry(
    new Map([
      [
        "Q1",
        {
          kind: "checkbox",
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
        expression: `concat(
          [for c in Q1.selected : c if c.value != 11],
          [{ value = 11, label = "Store Brand/Private Label" }]
        )`,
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
    expect(result.choices[0]?.when).toBe("contains(Q1.value, 1)");
    expect(result.choices[1]?.when).toBe("contains(Q1.value, 2)");
    expect(result.choices[2]?.when).toBeUndefined();
  });

  it("prepends static choices before piped selections", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression: `concat(
          [{ value = 0, label = "All of the above", exclusive = true }],
          [for c in Q1.selected : c]
        )`,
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
    expect(result.choices[0]?.when).toBeUndefined();
    expect(result.choices[1]?.when).toBe("contains(Q1.value, 1)");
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
    expect(result.choices.every((c) => c.when?.includes("contains(Q1"))).toBe(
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
            kind: "checkbox",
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
            kind: "checkbox",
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
          "concat(S8.selected, [for c in S9.selected : { value = c.value == 1 ? 13 : 14, label = c.label } if contains([1, 2], c.value) && !contains(S8.value, c.value == 1 ? 13 : 14)])",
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
    expect(result.choices[0]?.when).toContain("contains(S8.value, 13)");
    expect(result.choices[2]?.when).toContain("contains(S9.value, 1)");
    expect(result.choices[3]?.when).toContain("contains(S9.value, 2)");
  });
});

describe("Choice-array var aliases", () => {
  const ctx: ChoiceSourceRegistry = {
    ...registry(),
    varResources: new Map([
      [
        "Choices",
        {
          kind: "var",
          name: "Choices",
          expression:
            '[for code in [1, 2] : { value = code, label = "Option ${code}" } if code <= Q1.value]',
        },
      ],
      [
        "Alias",
        {
          kind: "var",
          name: "Alias",
          expression: "Choices.value",
        },
      ],
      [
        "Wrapped",
        {
          kind: "var",
          name: "Wrapped",
          expression:
            'concat(Alias.value, [{ value = 99, label = "None", exclusive = true }])',
        },
      ],
    ]),
  };

  it.each(["Choices.value", "Alias.value"])(
    "expands %s with labels and respondent-dependent conditions intact",
    (expression) => {
      expect(
        expandChoiceSource({ kind: "expression", expression }, ctx),
      ).toEqual({
        kind: "static",
        choices: [
          { value: 1, label: "Option 1", when: "1 <= Q1.value" },
          { value: 2, label: "Option 2", when: "2 <= Q1.value" },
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
        { value: 1, label: "Option 1", when: "1 <= Q1.value" },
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
      varResources: new Map([
        ["Broken", { kind: "var", name: "Broken", expression }],
        [
          "Indirect",
          {
            kind: "var",
            name: "Indirect",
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
      'concat([for y in [2010, 2009, 1935] : { value = y, label = "${y}" }], [{ value = 1934, label = "Before 1935" }])',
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

  it("expands negative literals from array vars with membership guards", () => {
    const ctx: ChoiceSourceRegistry = {
      ...registry(),
      varResources: new Map([
        [
          "Codes",
          {
            kind: "var",
            name: "Codes",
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
        { value: -1, label: "-1", when: "contains(Codes.value, -1)" },
        { value: 0, label: "0", when: "contains(Codes.value, 0)" },
        { value: 1, label: "1", when: "contains(Codes.value, 1)" },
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

  it("keeps a sign a sign when it is filled in before a slot", () => {
    const labels = (source: string) => {
      const result = expand(source);
      return result.kind === "static" && result.choices.map((c) => c.label);
    };
    expect(
      labels(
        '[for y in ["$", "US$", "%"] : { value = y, label = "Pay ${y}${Q1.value}" }]',
      ),
    ).toEqual([
      'Pay ${"$"}${Q1.value}',
      'Pay US${"$"}${Q1.value}',
      "Pay %${Q1.value}",
    ]);
    // `$${y}` is literal text, and a sign before a brace stays before it.
    expect(
      labels(
        '[for y in ["$"] : { value = y, label = "Type $${y} or ${y}{x}" }]',
      ),
    ).toEqual(["Type $${y} or $${x}"]);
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
      guarded.kind === "static" && guarded.choices.map((c) => c.when),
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
          kind: "checkbox",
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
    expect(result.choices[0]?.when).toBe("contains(Q1.value, 1)");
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

  it("works inside concat with appended static choices", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression: `concat(
          except(Q1.selected, 99),
          [{ value = 100, label = "Something else", otherSpecify = true }]
        )`,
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

describe("expandChoiceSource with a value made from an answer", () => {
  const ctx = registry();
  ctx.choiceLists.set("trees", {
    kind: "choiceList",
    name: "trees",
    choices: [
      { value: "s1", label: "Fern" },
      { value: "s2", label: "Moss" },
    ],
  });
  const expand = (expression: string) =>
    expandChoiceSource({ kind: "expression", expression }, ctx);
  const made = '"s${Skip.value}"';

  it.each([
    [`c.value != ${made}`, `"s1" != ${made}`],
    [`!contains([${made}, "s9"], c.value)`, `contains([${made}, "s9"], "s1")`],
    [`!contains(["s8", c.value], ${made})`, `contains(["s8", "s1"], ${made})`],
    ['c.value != "%{if Skip.answered}s1%{endif}"', "if Skip.answered"],
  ])("leaves the filter %s to each choice", (filter, when) => {
    const result = expand(`[for c in trees.choices : c if ${filter}]`);
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices.map((c) => c.value)).toEqual(["s1", "s2"]);
    expect(result.choices[0]?.when).toContain(when);
    expect(result.choices[1]?.when).toBeDefined();
  });

  it.each([made, `[${made}]`, `["s1", ${made}]`])(
    "does not settle except(…, %s)",
    (excluded) => {
      expect(expand(`except(trees.choices, ${excluded})`).kind).toBe(
        "unsupported",
      );
    },
  );

  it("does not settle except() over a choice with such a value", () => {
    expect(
      expand(`except([{ value = ${made}, label = "Own" }], ["s1"])`).kind,
    ).toBe("unsupported");
  });

  it("settles literal text, an escaped slot among it", () => {
    const result = expand(
      'except([{ value = "a$${b}", label = "A" }, { value = "c", label = "C" }], ["a$${b}"])',
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") return;
    expect(result.choices.map((c) => c.value)).toEqual(["c"]);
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
          terminate = { outcome = nonBuyer },
          exclusive = true,
          locked = true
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
      terminate: { outcome: "nonBuyer" },
      exclusive: true,
      locked: true,
    });
  });

  it("preserves the otherSpecify object form", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression: `[{
          value = 1,
          label = "Other",
          otherSpecify = { prompt = "Please specify", required = true }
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
    });
  });

  it("keeps a literal group with its own order", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression: `concat(
          [{ key = "domestic", label = "Domestic", order = "shuffle", choices = [{ value = 1, label = "Acme" }] }],
          [{ value = 99, label = "None", locked = true }]
        )`,
      },
      registry(),
    );
    expect(result).toEqual({
      kind: "static",
      choices: [
        {
          key: "domestic",
          label: "Domestic",
          order: "shuffle",
          choices: [{ value: 1, label: "Acme" }],
        },
        { value: 99, label: "None", locked: true },
      ],
    });
  });
});

describe("expandChoiceSource of a whole list", () => {
  it("inserts a choiceList read whole, and expands a filtered one", () => {
    const words: ChoiceListResource = {
      kind: "choiceList",
      name: "Words",
      choices: [
        { value: 1, label: "One" },
        { key: "more", label: "More", choices: [{ value: 2, label: "Two" }] },
      ],
    };
    const ctx = { ...registry(), choiceLists: new Map([["Words", words]]) };
    expect(
      expandChoiceSource(
        { kind: "expression", expression: "Words.choices" },
        ctx,
      ),
    ).toEqual({ kind: "insert", listName: "Words" });
    expect(
      expandChoiceSource(
        {
          kind: "expression",
          expression: "[for c in Words.choices : c if c.value != 1]",
        },
        ctx,
      ),
    ).toEqual({
      kind: "static",
      choices: [
        { key: "more", label: "More", choices: [{ value: 2, label: "Two" }] },
      ],
    });
  });
});

describe("expandChoiceSource ternary with listComp / literal branches", () => {
  const ctx = registry(
    new Map([
      [
        "Q1",
        {
          kind: "checkbox",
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
    expect(result.choices[0]?.when).toBe(
      "(contains(Q1.value, 1)) && ((D1.value == 1))",
    );
    expect(result.choices[2]?.when).toBe("!(D1.value == 1)");
  });
});
