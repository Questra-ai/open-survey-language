import { describe, expect, it } from "vitest";
import { ProgramSchema, type Program } from "../resources/index.ts";
import { buildResourceScopes } from "../resources/scopes.ts";
import { resourceTypeEnvironment } from "./type-environment.ts";
import {
  formatValueType,
  inferExpressionType,
  valueTypeAssignable,
  unionType,
} from "./value-types.ts";
import { verifyProgram } from "../verifier/index.ts";
const question = (name: string, values: (string | number | boolean)[]) => ({
  kind: "oneOf",
  name,
  prompt: "Pick",
  choices: {
    kind: "static",
    choices: values.map((value) => ({ value, label: String(value) })),
  },
});
const scalar = (name: string, flavor = "number") => ({
  kind: "scalar",
  name,
  scalar: flavor,
  prompt: "Value",
});
const env = (program: Program, path = "program[0]") => {
  const index = buildResourceScopes(program);
  return resourceTypeEnvironment(index, index.byPath.get(path)!);
};
const mismatches = (program: unknown) =>
  verifyProgram(ProgramSchema.parse(program)).triage.filter((f) =>
    f.reasons.some((r) => r.includes("expression produces")),
  );

describe("resource-produced and field-expected types", () => {
  it("infers oneOf values, selected records, boolean outputs and the unanswered state", () => {
    const program = ProgramSchema.parse([
      question("Numbers", [1, 2]),
      question("Flags", [true, false]),
      question("Mixed", [1, "other"]),
    ]);
    const context = env(program);
    expect(formatValueType(inferExpressionType("Numbers.value", context))).toBe(
      "integer | null",
    );
    expect(
      formatValueType(inferExpressionType("Numbers.selected.label", context)),
    ).toBe("string");
    expect(inferExpressionType("Numbers.answered", context)).toBe("boolean");
    expect(formatValueType(inferExpressionType("Flags.value", context))).toBe(
      "boolean | null",
    );
    expect(formatValueType(inferExpressionType("Mixed.value", context))).toBe(
      "integer | string | null",
    );
  });
  it("infers dynamic choices through typed compute output and fromList chains", () => {
    const program = ProgramSchema.parse([
      {
        kind: "compute",
        name: "Choices",
        type: "array",
        expression:
          '[{value: true, label: "Yes"}, {value: false, label: "No"}]',
      },
      {
        ...question("Dynamic", [1]),
        choices: { kind: "expression", expression: "Choices.value" },
      },
      {
        kind: "choiceList",
        name: "Words",
        choices: [{ value: "word", label: "Word" }],
      },
      {
        ...question("List", [1]),
        choices: { kind: "fromList", listName: "Words" },
      },
    ]);
    const context = env(program);
    expect(formatValueType(context.resolve("Dynamic"))).toBe("boolean | null");
    expect(formatValueType(context.resolve("List"))).toBe("string | null");
    expect(mismatches(program)).toEqual([]);
  });
  it.each([
    ["predicate", [{ ...scalar("N"), when: "12" }]],
    [
      "constraint",
      [{ ...scalar("N"), validation: [{ kind: "min", value: '"wrong"' }] }],
    ],
    [
      "choice visibility",
      [
        {
          ...question("Q", [1]),
          choices: {
            kind: "static",
            choices: [{ value: 1, label: "One", showIf: '"wrong"' }],
          },
        },
      ],
    ],
    [
      "choice source",
      [
        {
          ...question("Q", [1]),
          choices: { kind: "expression", expression: "[1, 2]" },
        },
      ],
    ],
    [
      "choice filter",
      [
        question("Q", [1]),
        {
          ...question("Next", [1]),
          choices: {
            kind: "fromSelections",
            sourceName: "Q",
            filter: "choice => 12",
          },
        },
      ],
    ],
    [
      "autoSet",
      [{ ...scalar("N"), autoSet: { when: "true", value: '"wrong"' } }],
    ],
    [
      "compute",
      [
        question("Q", [true, false]),
        { kind: "compute", name: "N", type: "number", expression: "Q.value" },
      ],
    ],
    [
      "receive",
      [
        {
          kind: "receive",
          name: "N",
          type: "number",
          from: { kind: "queryString", key: "n" },
          default: '"wrong"',
        },
      ],
    ],
    [
      "loop",
      [
        {
          kind: "forEach",
          name: "L",
          as: "item",
          over: "7",
          body: [scalar("N")],
        },
      ],
    ],
    ["group", [{ kind: "group", name: "G", when: "7", body: [scalar("N")] }]],
  ])("rejects known %s mismatches", (_name, program) =>
    expect(mismatches(program).length).toBeGreaterThan(0),
  );
  it("preserves compatible unions and runtime unknowns but rejects incompatible union branches", () => {
    expect(valueTypeAssignable(unionType("integer", "null"), "number")).toBe(
      true,
    );
    expect(
      valueTypeAssignable(
        unionType("integer", "string"),
        unionType("number", "string"),
      ),
    ).toBe(true);
    expect(valueTypeAssignable(unionType("integer", "string"), "number")).toBe(
      false,
    );
    expect(valueTypeAssignable("any", "number")).toBe(true);
    expect(
      mismatches([
        scalar("N"),
        {
          kind: "compute",
          name: "Result",
          type: "number",
          expression: "N.value",
        },
      ]),
    ).toEqual([]);
  });
  it("keeps loop-body resources lexical, types iterators and lifted outputs, and shares group scope", () => {
    const program = ProgramSchema.parse([
      {
        kind: "compute",
        name: "Items",
        type: "array",
        items: "number",
        expression: "[1,2]",
      },
      {
        kind: "forEach",
        name: "L",
        as: "item",
        over: "Items.value",
        body: [
          { kind: "group", name: "G", body: [scalar("Inside")] },
          {
            kind: "compute",
            name: "Local",
            type: "number",
            expression: "item",
          },
        ],
      },
      {
        kind: "compute",
        name: "Outside",
        type: "array",
        expression: "[for answer in L.Inside : answer.value]",
      },
    ]);
    const index = buildResourceScopes(program);
    expect(index.byPath.get("program[2]")!.declared.has("Inside")).toBe(false);
    expect(index.byPath.get("program[1].body[1]")!.declared.has("Inside")).toBe(
      true,
    );
    expect(env(program, "program[1].body[1]").resolve("item")).toBe("number");
    expect(
      formatValueType(env(program, "program[2]").resolve("L", "Inside")),
    ).toContain("Array<");
    expect(mismatches(program)).toEqual([]);
  });
  it("checks specialized function locals, assignments, predicates and returns", () => {
    const bad = {
      kind: "function",
      name: "Bad",
      returns: "number",
      body: [
        { kind: "local", name: "n", type: "number", value: '"wrong"' },
        { kind: "set", assignments: [{ name: "n", value: "false" }] },
        { kind: "if", when: "5", body: [{ kind: "return", value: '"wrong"' }] },
        { kind: "return", value: "false" },
      ],
    };
    expect(mismatches([bad])).toHaveLength(5);
    expect(
      mismatches([
        {
          kind: "function",
          name: "Good",
          returns: "number",
          body: [
            { kind: "param", name: "n", type: "number" },
            { kind: "return", value: "n + 1" },
          ],
        },
      ]),
    ).toEqual([]);
  });
  it("checks typed function arguments in expressions and templated content", () => {
    const fn = {
      kind: "function",
      name: "Numeric",
      returns: "number",
      body: [
        { kind: "param", name: "n", type: "number" },
        { kind: "return", value: "n" },
      ],
    };
    const result = verifyProgram(
      ProgramSchema.parse([
        fn,
        {
          kind: "compute",
          name: "BadCall",
          type: "number",
          expression: "Numeric(true)",
        },
        { ...scalar("Q"), prompt: "${Numeric(false)}" },
      ]),
    );
    expect(
      result.triage.filter((f) =>
        f.reasons.some((r) => r.includes("argument 1 of Numeric")),
      ),
    ).toHaveLength(2);
    expect(
      mismatches([
        {
          kind: "function",
          name: "Inferred",
          returns: "number",
          body: [
            { kind: "local", name: "flag", value: "true" },
            { kind: "return", value: "flag" },
          ],
        },
      ]),
    ).toHaveLength(1);
  });
  it("checks nested matrix allocation bounds in both valid and invalid forms", () => {
    const axis = { kind: "static", choices: [{ value: 1, label: "One" }] };
    const matrix = {
      kind: "matrix",
      name: "Allocation",
      prompt: "Allocate",
      rows: axis,
      cols: axis,
      answer: {
        kind: "allocate",
        scalar: "number",
        rowSum: { target: "Total.value" },
      },
    };
    expect(mismatches([scalar("Total"), matrix])).toEqual([]);
    const bad = structuredClone(matrix);
    bad.answer.rowSum.target = '"not numeric"';
    expect(
      mismatches([scalar("Total"), bad]).some(
        (f) => f.path === "program[1].answer.rowSum.target",
      ),
    ).toBe(true);
  });
});
