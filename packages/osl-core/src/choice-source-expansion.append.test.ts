import { describe, expect, it } from "vitest";
import {
  expandChoiceSource,
  type ChoiceSourceRegistry,
} from "./choice-source-expansion.ts";

const ctx: ChoiceSourceRegistry = {
  choiceLists: new Map([
    [
      "Tools",
      {
        kind: "choiceList",
        name: "Tools",
        choices: [
          {
            key: "power",
            label: "Power tools",
            choices: [{ value: "drill", label: "Drill" }],
          },
          { value: "saw", label: "Saw" },
        ],
      },
    ],
  ]),
  choiceInputs: new Map([
    [
      "Used",
      {
        kind: "checkbox",
        name: "Used",
        prompt: "Which tools have you used?",
        choices: { kind: "expression", expression: "Tools.choices" },
      },
    ],
  ]),
  choiceVars: new Map(),
  grids: new Map(),
};

describe("finite appended choices", () => {
  it("retains list groups and all authored properties on the appended choice", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression:
          'concat(Tools.choices, { value = "none", label = "None", exclusive = true, locked = true, when = Used.answered })',
      },
      ctx,
    );
    expect(result).toEqual({
      kind: "static",
      choices: [
        ...ctx.choiceLists.get("Tools")!.choices,
        {
          value: "none",
          label: "None",
          exclusive: true,
          locked: true,
          when: "Used.answered",
        },
      ],
    });
  });

  it("preserves selection predicates while keeping the appended answer unconditional", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression:
          'concat(Used.selected, { value = "other", label = "Something else" })',
      },
      ctx,
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") throw new Error("Expected finite choices");
    expect(
      result.choices.map((c) => ("when" in c ? c.when : undefined)),
    ).toEqual([
      'contains(Used.value, "drill")',
      'contains(Used.value, "saw")',
      undefined,
    ]);
  });

  it("appends a literal array of choices like a single choice", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression: 'concat(Tools.choices, [{ value = 7, label = "Other" }])',
      },
      ctx,
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") throw new Error("Expected finite choices");
    expect(result.choices.map((c) => ("value" in c ? c.value : c.key))).toEqual(
      ["power", "saw", 7],
    );
  });

  it.each([
    'concat(Unknown.choices, { value = 7, label = "Other" })',
    "concat(Tools.choices, Unknown.choice)",
  ])(
    "does not silently materialize an unsupported expression: %s",
    (expression) => {
      expect(
        expandChoiceSource({ kind: "expression", expression }, ctx).kind,
      ).toBe("unsupported");
    },
  );
});
