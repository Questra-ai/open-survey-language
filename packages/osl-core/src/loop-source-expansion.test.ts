import { describe, expect, it } from "vitest";

import { expandLoopSource } from "./loop-source-expansion.ts";
import type { Program } from "./types.ts";

function registryFromProgram(program: Program) {
  const picks = new Map(
    program.filter((r) => r.kind === "pick").map((r) => [r.name, r]),
  );
  const varResources = new Map(
    program.filter((r) => r.kind === "var").map((r) => [r.name, r]),
  );
  const choiceLists = new Map(
    program.filter((r) => r.kind === "choiceList").map((r) => [r.name, r]),
  );
  const choiceInputs = new Map(
    program
      .filter(
        (r) => r.kind === "radio" || r.kind === "checkbox" || r.kind === "rank",
      )
      .map((r) => [r.name, r]),
  );
  const choiceVars = new Map(
    program
      .filter(
        (r) => r.kind === "var" && (r.type === "single" || r.type === "multi"),
      )
      .map((r) => [r.name, r]),
  );
  const grids = new Map(
    program
      .filter(
        (r) =>
          r.kind === "radioGrid" ||
          r.kind === "checkboxGrid" ||
          r.kind === "numberGrid" ||
          r.kind === "textGrid",
      )
      .map((r) => [r.name, r]),
  );
  return {
    picks,
    varResources,
    choiceLists,
    choiceInputs,
    choiceVars,
    grids,
  };
}

describe("expandLoopSource", () => {
  it("resolves what a pick gives: a version's tasks, or its items", () => {
    const program: Program = [
      { kind: "metadata", name: "T", locale: "en-US" },
      { kind: "table", name: "conceptDesign", from: "concepts.csv" },
      { kind: "pick", name: "concepts", from: "conceptDesign.versions" },
      { kind: "pick", name: "pool", from: "brands.choices", count: 2 },
      { kind: "var", name: "order", expression: "concepts.value[0].tasks" },
    ];
    const registry = registryFromProgram(program);
    expect(
      expandLoopSource("concepts.value[0].tasks", "task", registry),
    ).toEqual({ kind: "picked", pickName: "concepts", of: "tasks" });
    expect(expandLoopSource("order.value", "task", registry)).toEqual({
      kind: "picked",
      pickName: "concepts",
      of: "tasks",
    });
    expect(expandLoopSource("pool.value", "brand", registry)).toEqual({
      kind: "picked",
      pickName: "pool",
      of: "items",
    });
    expect(
      expandLoopSource(
        "Eligible.value == 1 ? concepts.value[0].tasks : null",
        "task",
        registry,
      ),
    ).toEqual({
      kind: "picked",
      pickName: "concepts",
      of: "tasks",
      when: "Eligible.value == 1",
    });
  });

  it("expands a grid row comprehension with per-slot conditions", () => {
    const program: Program = [
      { kind: "metadata", name: "T", locale: "en-US" },
      {
        kind: "radioGrid",
        name: "Q11",
        prompt: "Rate items",
        rows: {
          kind: "static",
          choices: [
            { value: 1, label: "Item A" },
            { value: 2, label: "Item B" },
            { value: 5, label: "Item E" },
          ],
        },
        columns: {
          kind: "static",
          choices: [
            { value: 1, label: "Low" },
            { value: 4, label: "High" },
            { value: 5, label: "Very high" },
          ],
        },
      },
    ];
    const over =
      "[for r in Q11.rows : r if contains([1, 2, 5], r.value) && (Q11.value[r.value] == 4 || Q11.value[r.value] == 5)]";
    const result = expandLoopSource(
      over,
      "concern",
      registryFromProgram(program),
    );
    expect(result.kind).toBe("finite-slots");
    if (result.kind !== "finite-slots") return;
    expect(result.slots).toHaveLength(3);
    expect(result.slots[0]).toMatchObject({
      value: 1,
      label: "Item A",
      provenance: { kind: "grid-row", gridName: "Q11" },
    });
    // The `||` group stays grouped under the `&&`.
    expect(result.slots.map((slot) => slot.when)).toEqual([
      "contains([1, 2, 5], 1) && (Q11.value[1] == 4 || Q11.value[1] == 5)",
      "contains([1, 2, 5], 2) && (Q11.value[2] == 4 || Q11.value[2] == 5)",
      "contains([1, 2, 5], 5) && (Q11.value[5] == 4 || Q11.value[5] == 5)",
    ]);
  });

  it("merges ternary gate into slot condition", () => {
    const program: Program = [
      { kind: "metadata", name: "T", locale: "en-US" },
      {
        kind: "radio",
        name: "Q14",
        prompt: "Gate?",
        choices: {
          kind: "static",
          choices: [{ value: 1, label: "Yes" }],
        },
      } as never,
      {
        kind: "checkbox",
        name: "Q26",
        prompt: "Channels?",
        choices: {
          kind: "static",
          choices: [
            { value: 1, label: "Email" },
            { value: 9, label: "Other" },
          ],
        },
      } as never,
    ];
    const over = "contains(Q14.value, 1) ? Q26.selected : null";
    const result = expandLoopSource(
      over,
      "channel",
      registryFromProgram(program),
    );
    expect(result.kind).toBe("finite-slots");
    if (result.kind !== "finite-slots") return;
    expect(result.slots).toHaveLength(2);
    expect(result.slots[0]?.when).toContain("contains(Q14.value, 1)");
    expect(result.slots[0]?.when).toContain("contains(Q26.value, 1)");
  });

  it("expands choiceList.choices member", () => {
    const program: Program = [
      { kind: "metadata", name: "T", locale: "en-US" },
      {
        kind: "choiceList",
        name: "advertsV1",
        choices: [
          { value: 1, label: "Advert 1" },
          { value: 2, label: "Advert 2" },
        ],
      },
    ];
    const result = expandLoopSource(
      "advertsV1.choices",
      "advert",
      registryFromProgram(program),
    );
    expect(result.kind).toBe("finite-slots");
    if (result.kind !== "finite-slots") return;
    expect(result.slots).toHaveLength(2);
    expect(result.slots.map((s) => s.value)).toEqual([1, 2]);
  });

  it("expands shuffle-array var alias used as forEach.over", () => {
    const program: Program = [
      { kind: "metadata", name: "T", locale: "en-US" },
      {
        kind: "var",
        name: "TourismBlockOrder",
        expression: `shuffle([
          { value = "Q18", label = "benefits" },
          { value = "Q19", label = "issues" },
        ])`,
      },
    ];
    const result = expandLoopSource(
      "TourismBlockOrder.value",
      "arm",
      registryFromProgram(program),
    );
    expect(result.kind).toBe("finite-slots");
    if (result.kind !== "finite-slots") return;
    expect(result.randomizeOrder).toBe(true);
    expect(result.slots).toHaveLength(2);
    expect(result.slots.map((s) => s.value)).toEqual(["Q18", "Q19"]);
    expect(result.slots[0]?.provenance).toEqual({ kind: "array-literal" });
  });

  it("expands plain array var without shuffle as ordered finite slots", () => {
    const program: Program = [
      { kind: "metadata", name: "T", locale: "en-US" },
      {
        kind: "var",
        name: "BlockOrder",
        expression: `[
          { value = "A", label = "first" },
          { value = "B", label = "second" },
        ]`,
      },
    ];
    const result = expandLoopSource(
      "BlockOrder.value",
      "arm",
      registryFromProgram(program),
    );
    expect(result.kind).toBe("finite-slots");
    if (result.kind !== "finite-slots") return;
    expect(result.randomizeOrder).toBe(false);
    expect(result.slots.map((s) => s.value)).toEqual(["A", "B"]);
  });

  it("expands direct shuffle([...]) over expression", () => {
    const result = expandLoopSource(
      `shuffle([
        { value = "Q14", label = "promo a" },
        { value = "Q14b", label = "promo b" },
      ])`,
      "promo",
      registryFromProgram([{ kind: "metadata", name: "T", locale: "en-US" }]),
    );
    expect(result.kind).toBe("finite-slots");
    if (result.kind !== "finite-slots") return;
    expect(result.randomizeOrder).toBe(true);
    expect(result.slots.map((s) => s.value)).toEqual(["Q14", "Q14b"]);
  });

  it("expands ternary between two choiceLists with gated conditions", () => {
    const program: Program = [
      { kind: "metadata", name: "T", locale: "en-US" },
      { kind: "table", name: "taglineDesign", from: "taglines.csv" },
      { kind: "pick", name: "taglineArm", from: "taglineDesign.versions" },
      {
        kind: "choiceList",
        name: "advertsV1",
        choices: [
          { value: 1, label: "V1 Ad 1" },
          { value: 2, label: "V1 Ad 2" },
        ],
      },
      {
        kind: "choiceList",
        name: "advertsV2",
        choices: [
          { value: 4, label: "V2 Ad 1" },
          { value: 5, label: "V2 Ad 2" },
        ],
      },
    ];
    const over =
      "taglineArm.value[0].version == 1 ? advertsV1.choices : advertsV2.choices";
    const result = expandLoopSource(
      over,
      "advert",
      registryFromProgram(program),
    );
    expect(result.kind).toBe("finite-slots");
    if (result.kind !== "finite-slots") return;
    expect(result.slots).toHaveLength(4);
    expect(result.slots[0]?.when).toContain("taglineArm.value[0].version == 1");
    expect(result.slots[2]?.when).toContain(
      "!(taglineArm.value[0].version == 1)",
    );
  });
});
