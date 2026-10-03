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
            value: "drill",
            label: "Drill",
            group: "power",
            groupLabel: "Power tools",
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
        kind: "manyOf",
        name: "Used",
        prompt: "Which tools have you used?",
        choices: { kind: "fromList", listName: "Tools" },
      },
    ],
  ]),
  choiceComputes: new Map(),
  matrices: new Map(),
};

describe("finite appended choices", () => {
  it("retains list headings and all authored properties on the appended choice", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression:
          'append(Tools.choices, { value = "none", label = "None", exclusive = true, lockPosition = true, group = "other", groupLabel = "Other responses" })',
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
          lockPosition: true,
          group: "other",
          groupLabel: "Other responses",
        },
      ],
    });
  });

  it("preserves selection predicates while keeping the appended answer unconditional", () => {
    const result = expandChoiceSource(
      {
        kind: "expression",
        expression:
          'append(Used.selected, { value = "other", label = "Something else" })',
      },
      ctx,
    );
    expect(result.kind).toBe("static");
    if (result.kind !== "static") throw new Error("Expected finite choices");
    expect(result.choices.map((c) => c.showIf)).toEqual([
      'contains(Used, "drill")',
      'contains(Used, "saw")',
      undefined,
    ]);
  });

  it.each([
    'append(Unknown.choices, { value = 7, label = "Other" })',
    "append(Tools.choices, Unknown.choice)",
    'append(Tools.choices, [{ value = 7, label = "Other" }])',
  ])(
    "does not silently materialize an unsupported expression: %s",
    (expression) => {
      expect(
        expandChoiceSource({ kind: "expression", expression }, ctx).kind,
      ).toBe("unsupported");
    },
  );
});
