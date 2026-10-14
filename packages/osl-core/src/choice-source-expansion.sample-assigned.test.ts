import { describe, expect, it } from "vitest";

import {
  expandChoiceSource,
  resolveSampleFlattenBinding,
} from "./choice-source-expansion.ts";
import type { Program } from "./types.ts";

function registryFromProgram(program: Program) {
  const samples = new Map(
    program.filter((r) => r.kind === "sample").map((r) => [r.name, r]),
  );
  const computes = new Map(
    program.filter((r) => r.kind === "compute").map((r) => [r.name, r]),
  );
  return {
    samples,
    computes,
    choiceLists: new Map(),
    choiceInputs: new Map(),
    choiceComputes: new Map(),
    matrices: new Map(),
  };
}

describe("resolveSampleFlattenBinding", () => {
  const program: Program = [
    { kind: "metadata", name: "T", locale: "en-US" },
    {
      kind: "sample",
      name: "ideaAllocation",
      items: [
        { value: 1, label: "Idea 1" },
        { value: 2, label: "Idea 2" },
      ],
      strategy: { algorithm: "random" },
      pickN: 2,
      rounds: 1,
    } as never,
    {
      kind: "compute",
      name: "assignedIdeas",
      type: "array",
      expression: "flatten(ideaAllocation.assigned)",
    },
  ];

  it("resolves flatten(sample.assigned) directly", () => {
    expect(
      resolveSampleFlattenBinding(
        "flatten(ideaAllocation.assigned)",
        registryFromProgram(program),
      ),
    ).toEqual({
      sampleName: "ideaAllocation",
      valuesRef: "flatten(ideaAllocation.assigned)",
    });
  });

  it("resolves compute alias to flatten(sample.assigned)", () => {
    expect(
      resolveSampleFlattenBinding(
        "assignedIdeas",
        registryFromProgram(program),
      ),
    ).toEqual({
      sampleName: "ideaAllocation",
      valuesRef: "assignedIdeas",
    });
  });
});

describe("expandChoiceSource sample flatten", () => {
  it("expands assigned ideas with per-item showIf guards", () => {
    const program: Program = [
      { kind: "metadata", name: "T", locale: "en-US" },
      {
        kind: "sample",
        name: "ideaAllocation",
        items: [
          { value: 1, label: "Idea 1" },
          { value: 2, label: "Idea 2" },
        ],
        strategy: { algorithm: "random" },
        pickN: 2,
        rounds: 1,
      } as never,
      {
        kind: "compute",
        name: "assignedIdeas",
        type: "array",
        expression: "flatten(ideaAllocation.assigned)",
      },
    ];

    const expanded = expandChoiceSource(
      { kind: "expression", expression: "assignedIdeas" },
      registryFromProgram(program),
    );
    expect(expanded.kind).toBe("static");
    if (expanded.kind !== "static") return;
    expect(expanded.choices).toHaveLength(2);
    expect(expanded.choices[0]?.showIf).toBe("contains(assignedIdeas, 1)");
    expect(expanded.choices[1]?.showIf).toBe("contains(assignedIdeas, 2)");
  });

  it("expands list comprehension over sample.items with assigned filter", () => {
    const program: Program = [
      { kind: "metadata", name: "T", locale: "en-US" },
      {
        kind: "sample",
        name: "ideaAllocation",
        items: [
          { value: 1, label: "Idea 1" },
          { value: 2, label: "Idea 2" },
        ],
        strategy: { algorithm: "random" },
        pickN: 2,
        rounds: 1,
      } as never,
      {
        kind: "compute",
        name: "assignedIdeas",
        type: "array",
        expression: "flatten(ideaAllocation.assigned)",
      },
    ];

    const expanded = expandChoiceSource(
      {
        kind: "expression",
        expression:
          "[for c in ideaAllocation.items : c if contains(assignedIdeas, c.value)]",
      },
      registryFromProgram(program),
    );
    expect(expanded.kind).toBe("static");
    if (expanded.kind !== "static") return;
    expect(expanded.choices).toHaveLength(2);
    expect(expanded.choices[0]?.showIf).toBe("contains(assignedIdeas, 1)");
    expect(expanded.choices[1]?.showIf).toBe("contains(assignedIdeas, 2)");
  });
});
