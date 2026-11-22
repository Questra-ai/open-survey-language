import { describe, expect, it } from "vitest";
import type { Program, Resource } from "./types.ts";
import { orderHiddenResourcesAfterDependencies } from "./order-hidden-resources.ts";

describe("orderHiddenResourcesAfterDependencies", () => {
  it("moves quota resources after referenced questions without reordering visible questions", () => {
    const program: Program = [
      metadata(),
      quota("sampleCells", ["Q2 == 1", "Q8 == 2"]),
      radio("Q1"),
      radio("Q2"),
      radio("Q8"),
      radio("Q9"),
    ];

    expect(names(orderHiddenResourcesAfterDependencies(program))).toEqual([
      "metadata",
      "Q1",
      "Q2",
      "Q8",
      "sampleCells",
      "Q9",
    ]);
  });

  it("moves vars before fixed visible consumers when dependencies allow it", () => {
    const program: Program = [
      metadata(),
      radio("Q1"),
      radio("Q2", { when: "Derived == 1" }),
      varResource("Derived", "Q1 == 1"),
    ];

    expect(names(orderHiddenResourcesAfterDependencies(program))).toEqual([
      "metadata",
      "Q1",
      "Derived",
      "Q2",
    ]);
  });

  it("preserves visible resource order even when hidden resources move around them", () => {
    const program: Program = [
      metadata(),
      sample("earlySample"),
      radio("Q1"),
      quota("lateQuota", ["Q3 == 1"]),
      radio("Q2"),
      radio("Q3"),
      varResource("helper", "Q1 == 1"),
    ];

    const ordered = orderHiddenResourcesAfterDependencies(program);

    expect(visibleNames(ordered)).toEqual(["metadata", "Q1", "Q2", "Q3"]);
    expect(names(ordered)).toEqual([
      "metadata",
      "earlySample",
      "Q1",
      "Q2",
      "Q3",
      "lateQuota",
      "helper",
    ]);
  });

  it("does not let unrelated hidden resources block a var from its visible consumer", () => {
    const program: Program = [
      metadata(),
      radio("Q1"),
      radio("Q2", { when: "helper == true" }),
      quota("lateQuota", ["Q3 == 1"]),
      radio("Q3"),
      varResource("helper", "Q1 == 1"),
    ];

    expect(names(orderHiddenResourcesAfterDependencies(program))).toEqual([
      "metadata",
      "Q1",
      "helper",
      "Q2",
      "Q3",
      "lateQuota",
    ]);
  });

  it("uses expression AST references instead of matching identifiers inside strings", () => {
    const program: Program = [
      metadata(),
      quota("sampleCells", ['Q2 == "Q8"']),
      radio("Q1"),
      radio("Q2"),
      radio("Q8"),
    ];

    expect(names(orderHiddenResourcesAfterDependencies(program))).toEqual([
      "metadata",
      "Q1",
      "Q2",
      "sampleCells",
      "Q8",
    ]);
  });

  it("moves var resources after matrix and multi-select dependencies used in comprehensions", () => {
    const program: Program = [
      metadata(),
      varResource(
        "selfHasNoListedAsthmaMedication",
        "length([for row in Q14a.rows : row if contains([1, 2, 3, 4, 5, 6, 7, 9, 10], row.value) && contains([1, 2], Q14a.value[row.value])]) == 0 && length([for value in Q14b : value if contains([16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36], value)]) == 0",
      ),
      varResource(
        "childHasNoListedAsthmaMedication",
        "length([for row in Q15a.rows : row if contains([1, 2], Q15a.value[row.value])]) == 0 && length([for value in Q15b : value if contains([16, 17, 18], value)]) == 0",
      ),
      radio("Q1"),
      matrix("Q14a"),
      checkbox("Q14b"),
      matrix("Q15a"),
      checkbox("Q15b"),
      {
        kind: "terminate",
        name: "terminate7",
        code: "screenOut",
        when: "selfHasNoListedAsthmaMedication.value && childHasNoListedAsthmaMedication.value",
      } as Resource,
    ];

    expect(names(orderHiddenResourcesAfterDependencies(program))).toEqual([
      "metadata",
      "Q1",
      "Q14a",
      "Q14b",
      "selfHasNoListedAsthmaMedication",
      "Q15a",
      "Q15b",
      "childHasNoListedAsthmaMedication",
      "terminate7",
    ]);
  });
});

function metadata(): Resource {
  return { kind: "metadata", name: "Test", locale: "en-US" };
}

function radio(name: string, extra: Partial<Resource> = {}): Resource {
  return {
    kind: "radio",
    name,
    prompt: name,
    choices: {
      kind: "static",
      choices: [
        { value: 1, label: "Yes" },
        { value: 2, label: "No" },
      ],
    },
    ...extra,
  } as Resource;
}

function checkbox(name: string): Resource {
  return {
    kind: "checkbox",
    name,
    prompt: name,
    choices: {
      kind: "static",
      choices: [
        { value: 16, label: "A" },
        { value: 17, label: "B" },
        { value: 18, label: "C" },
      ],
    },
  };
}

function matrix(name: string): Resource {
  return {
    kind: "matrix",
    name,
    prompt: name,
    rows: {
      kind: "static",
      choices: [
        { value: 1, label: "A" },
        { value: 2, label: "B" },
        { value: 16, label: "C" },
      ],
    },
    cols: {
      kind: "static",
      choices: [
        { value: 1, label: "Yes" },
        { value: 2, label: "Maybe" },
      ],
    },
    answer: { kind: "pickOne" },
  };
}

function varResource(name: string, expression: string): Resource {
  return {
    kind: "var",
    name,
    type: "boolean",
    expression,
  };
}

function quota(name: string, whens: string[]): Resource {
  return {
    kind: "quota",
    name,
    buckets: whens.map((when, index) => ({
      name: `bucket${index + 1}`,
      when,
      target: 100,
    })),
  };
}

function sample(name: string): Resource {
  return {
    kind: "sample",
    name,
    pickN: 1,
    rounds: 1,
    strategy: { algorithm: "random" },
    items: [
      { value: 1, label: "A" },
      { value: 2, label: "B" },
    ],
  };
}

function names(program: Program): string[] {
  return program.map((resource) => {
    if (resource.kind === "metadata") return "metadata";
    return resource.name;
  });
}

function visibleNames(program: Program): string[] {
  return names(
    program.filter(
      (resource) =>
        !["var", "quota", "sample", "cross"].includes(resource.kind),
    ),
  );
}
