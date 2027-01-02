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
import { compileHcl } from "../index.ts";
const question = (name: string, values: (string | number | boolean)[]) => ({
  kind: "radio",
  name,
  prompt: "Pick",
  choices: {
    kind: "static",
    choices: values.map((value) => ({ value, label: String(value) })),
  },
});
const number = (name: string) => ({
  kind: "number",
  name,
  prompt: "Value",
});
const env = (program: Program, path = "program[0]") => {
  const index = buildResourceScopes(program);
  return resourceTypeEnvironment(index, index.byPath.get(path)!);
};
const mismatches = (program: unknown) =>
  verifyProgram(ProgramSchema.parse(program)).triage.filter((f) =>
    f.reasons.some(
      (r) =>
        r.includes("expression produces") || r.includes("takes true or false"),
    ),
  );

describe("resource-produced and field-expected types", () => {
  it("types the key a for binds as an index of a list, and leaves a record's unknown", () => {
    const program = ProgramSchema.parse([
      {
        kind: "radioGrid",
        name: "Rate",
        prompt: "Rate",
        rows: { kind: "static", choices: [{ value: "a", label: "A" }] },
        columns: { kind: "static", choices: [{ value: 3, label: "Good" }] },
      },
    ]);
    const typeOf = (expression: string) =>
      formatValueType(inferExpressionType(expression, env(program)));
    expect(typeOf('[for i, word in ["a", "b"] : i]')).toBe("Array<integer>");
    expect(typeOf("[for row, v in Rate.value : v]")).not.toBe("Array<unknown>");
    expect(typeOf("[for row, v in Rate.value : row if v == 3]")).toBe(
      "Array<unknown>",
    );
  });

  it("infers radio values, selected records, boolean outputs and the unanswered state", () => {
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
  it("infers dynamic choices through typed var output and list outputs", () => {
    const program = ProgramSchema.parse([
      {
        kind: "var",
        name: "Choices",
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
        choices: { kind: "expression", expression: "Words.choices" },
      },
    ]);
    const context = env(program);
    expect(formatValueType(context.resolve("Dynamic", "value"))).toBe(
      "boolean | null",
    );
    expect(formatValueType(context.resolve("List", "value"))).toBe(
      "string | null",
    );
    expect(mismatches(program)).toEqual([]);
  });
  it.each([
    ["predicate", [{ ...number("N"), when: "12" }]],
    [
      "constraint",
      [{ ...number("N"), validation: [{ expression: '"wrong"' }] }],
    ],
    [
      "choice visibility",
      [
        {
          ...question("Q", [1]),
          choices: {
            kind: "static",
            choices: [{ value: 1, label: "One", when: '"wrong"' }],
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
      "autoSet",
      [{ ...number("N"), autoSet: { when: "true", value: '"wrong"' } }],
    ],
    [
      "var",
      [
        question("Q", [true, false]),
        { kind: "var", name: "N", type: "number", expression: "Q.value" },
      ],
    ],
    [
      "param",
      [
        {
          kind: "param",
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
          over: "7",
          body: [number("N")],
        },
      ],
    ],
    ["group", [{ kind: "group", name: "G", when: "7", body: [number("N")] }]],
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
        number("N"),
        {
          kind: "var",
          name: "Result",
          type: "number",
          expression: "N.value",
        },
      ]),
    ).toEqual([]);
  });
  it("keeps loop-body resources lexical, types the current pass and the list of passes, and shares group scope", () => {
    const program = ProgramSchema.parse([
      {
        kind: "var",
        name: "Items",
        expression: "[1,2]",
      },
      {
        kind: "forEach",
        name: "L",
        over: "Items.value",
        body: [
          { kind: "group", name: "G", body: [number("Inside")] },
          {
            kind: "var",
            name: "Local",
            type: "number",
            expression: "L.item + L.index",
          },
        ],
      },
      {
        kind: "var",
        name: "Outside",
        expression: "[for pass in L : pass.Inside.value]",
      },
    ]);
    const index = buildResourceScopes(program);
    expect(index.byPath.get("program[2]")!.declared.has("Inside")).toBe(false);
    expect(index.byPath.get("program[1].body[1]")!.declared.has("Inside")).toBe(
      true,
    );
    expect(env(program, "program[1].body[1]").resolve("L", "item")).toBe(
      "integer",
    );
    expect(formatValueType(env(program, "program[2]").resolve("L"))).toBe(
      "Array<{ item: integer, index: integer, G: { presented: boolean }, Inside: { value: number | null, optOut: null, prompt: string | null, answered: boolean, presented: boolean, elapsedSeconds: number | null }, Local: { value: number } }>",
    );
    expect(mismatches(program)).toEqual([]);
  });
  it("checks a grid's rows and columns written as expressions", () => {
    const axis = { kind: "static", choices: [{ value: 1, label: "One" }] };
    const grid = {
      kind: "numberGrid",
      name: "Allocation",
      prompt: "Allocate",
      rows: { kind: "expression", expression: "Brands.choices" },
      columns: axis,
    };
    const brands = {
      kind: "choiceList",
      name: "Brands",
      choices: [{ value: "a", label: "A" }],
    };
    expect(mismatches([brands, grid])).toEqual([]);
    const bad = structuredClone(grid);
    bad.rows.expression = "Total.value";
    expect(
      mismatches([number("Total"), bad]).some(
        (f) => f.path === "program[1].rows.expression",
      ),
    ).toBe(true);
  });
});

describe("the rows of a table that declares its columns", () => {
  it("are typed only where the verifier's type checks ask for it", async () => {
    const compiled = await compileHcl(`table "stores" {
  rows    = [{ code = "n1", visits = 3 }]
  columns = { code = "text", visits = "number" }
}`);
    const program = ProgramSchema.parse(compiled.program);
    const index = buildResourceScopes(program);
    const scope = index.byPath.get("program[0]")!;
    const read = (options?: { tableRows?: boolean }) =>
      formatValueType(
        inferExpressionType(
          "rows(stores)[0].visits",
          resourceTypeEnvironment(index, scope, undefined, options),
        ),
      );
    // Transpilers and every other reader see cells as unknown, as before.
    expect(read()).toBe(formatValueType("any"));
    // The verifier reads a cell as its column's type: whether a row leaves
    // it empty is the file's to say.
    expect(read({ tableRows: true })).toBe(formatValueType("number"));
  });
});

describe("a sum of many terms", () => {
  // Inferring each operand of `+` twice doubled the work at every term: a
  // 30-term count of conditions took about an hour. Counting the reads keeps
  // the check exact without timing it, and a regression fails instead of
  // hanging the run.
  it("reads each term once while inferring a whole number", () => {
    const reads: string[] = [];
    const terms = Array.from({ length: 16 }, (_, n) => `count${n}`);
    const type = inferExpressionType(`${terms.join(" + ")} - 1`, {
      resolve: (name) => (reads.push(name), "integer"),
      call: () => "any",
      wholeArithmetic: true,
    });
    expect(type).toBe("integer");
    expect(reads).toEqual(terms);
  });
});

describe("values that build on one another", () => {
  const steps = (expression: (step: number) => string, count: number) =>
    ProgramSchema.parse([
      number("Start"),
      ...Array.from({ length: count }, (_, step) => ({
        kind: "var",
        name: `Step${step}`,
        expression: expression(step),
      })),
    ]);
  const typeOf = (program: Program, step: number, context = env(program)) =>
    formatValueType(inferExpressionType(`Step${step}.value`, context));

  // Each value reads the one before it twice. Typing a value again for every
  // path to it doubles the work at each step, which made one survey's check
  // take over 20 seconds. Counting the reads keeps the test exact.
  it("types each value once however many paths read it", () => {
    const program = steps((step) => {
      const from = step === 0 ? "Start.value" : `Step${step - 1}.value`;
      return `Start.value == 1 ? ${from} : ${from}`;
    }, 12);
    let reads = 0;
    for (const resource of program) {
      if (resource.kind !== "var") continue;
      const { expression } = resource;
      Object.defineProperty(resource, "expression", {
        get: () => (reads++, expression),
      });
    }
    const context = env(program);
    reads = 0;
    expect(typeOf(program, 11, context)).toBe("number | null");
    const once = reads;
    expect(once).toBeLessThanOrEqual(12 * 3);
    expect(typeOf(program, 11, context)).toBe("number | null");
    expect(reads).toBe(once);
  });

  it("types a value in a cycle the same whichever is read first", () => {
    const program = steps((step) => `[Step${(step + 1) % 3}.value]`, 3);
    const context = env(program);
    const alone = [0, 1, 2].map((step) => typeOf(program, step));
    expect([2, 1, 0].map((step) => typeOf(program, step, context))).toEqual(
      alone.toReversed(),
    );
  });
});
