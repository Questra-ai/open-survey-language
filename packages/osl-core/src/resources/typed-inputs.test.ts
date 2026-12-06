import { describe, expect, it } from "vitest";
import {
  compileHcl,
  ProgramSchema,
  serializeProgramToHcl,
  translatableFields,
  verifyProgram,
  type Program,
} from "../index.ts";
import { buildResourceScopes } from "./scopes.ts";
import { resourceTypeEnvironment } from "../expressions/type-environment.ts";
import {
  formatValueType,
  inferExpressionType,
} from "../expressions/value-types.ts";

async function compile(source: string) {
  const result = await compileHcl(source);
  expect(result.error).toBeUndefined();
  return result.program as Program;
}
async function program(source: string): Promise<Program> {
  return ProgramSchema.parse(await compile(source));
}
async function schemaIssues(source: string) {
  const parsed = ProgramSchema.safeParse(await compile(source));
  return parsed.success
    ? []
    : parsed.error.issues.map((issue) => [issue.path, issue.message]);
}
function findings(p: Program) {
  return verifyProgram(p).triage.map((f) => [f.path, f.level, ...f.reasons]);
}
function typeOf(p: Program, expression: string) {
  const index = buildResourceScopes(p);
  const env = resourceTypeEnvironment(
    index,
    index.byPath.get(`program[${p.length - 1}]`)!,
  );
  return formatValueType(inferExpressionType(expression, env));
}

const all = `text "email" {
  prompt      = "Your email address?"
  placeholder = "name@example.com"
  format      = "email"
  minLength   = 3
  maxLength   = 120
  pattern     = "[^@ ]+@[^@ ]+"
  messages    = { required = "Required.", length = "Too long.", format = "Not an email." }
}
number "age" {
  prompt   = "Your age?"
  integer  = true
  min      = 18
  max      = 99
  default  = 30
  optOut   = [{ value = "refused", label = "Prefer not to say" }, { value = 98, label = "Don't know" }]
  messages = { range = "Between 18 and 99." }
}
date "visited" {
  prompt    = "When did you last visit?"
  precision = "month"
  min       = "2020-01"
  max       = "2024-12"
}
time "woke" {
  prompt    = "When did you wake up?"
  precision = "second"
  min       = "04:00:00"
}
textList "needs" {
  prompt     = "What would you use it for?"
  minEntries = 1
  maxEntries = 3
  maxLength  = 40
}
numberList "ages" {
  prompt     = "How old is each child?"
  maxEntries = 6
  integer    = true
  min        = 0
  max        = 25
  optional   = true
  messages   = { required = "Give at least one age.", range = "Between 0 and 25." }
}
date "booked" {
  prompt = "When did you book?"
  max    = visited.value
}
`;

describe("typed inputs", () => {
  it("compile, verify cleanly and round-trip through HCL", async () => {
    const p = await program(all);
    expect(p.map((r) => r.kind)).toEqual([
      "text",
      "number",
      "date",
      "time",
      "textList",
      "numberList",
      "date",
    ]);
    expect(p[0]).toMatchObject({
      placeholder: "name@example.com",
      format: "email",
      minLength: 3,
      maxLength: 120,
      messages: {
        required: "Required.",
        length: "Too long.",
        format: "Not an email.",
      },
    });
    expect(p[1]).toMatchObject({
      integer: true,
      min: 18,
      max: 99,
      default: "30",
      optOut: [
        { value: "refused", label: "Prefer not to say" },
        { value: 98, label: "Don't know" },
      ],
    });
    expect(p[2]).toMatchObject({
      precision: "month",
      min: '"2020-01"',
      max: '"2024-12"',
    });
    expect(p[4]).toMatchObject({ minEntries: 1, maxEntries: 3 });
    expect(p[5]).toMatchObject({ maxEntries: 6, min: 0, max: 25 });
    expect(p[6]).toMatchObject({ max: "visited.value" });
    expect(findings(p)).toEqual([]);
    expect(await program(serializeProgramToHcl(p))).toEqual(p);
  });

  it("type their outputs from the element", async () => {
    const p = await program(all + 'var "probe" {\n expression = 1\n}');
    expect(typeOf(p, "email.value")).toBe("string | null");
    expect(typeOf(p, "age.value")).toBe("integer | null");
    expect(typeOf(p, "age.optOut")).toBe("string | integer | null");
    expect(typeOf(p, "email.optOut")).toBe("null");
    expect(typeOf(p, "visited.value")).toBe("string | null");
    expect(typeOf(p, "needs.value")).toBe("Array<string> | null");
    expect(typeOf(p, "ages.value")).toBe("Array<integer> | null");
    expect(typeOf(p, "woke.answered")).toBe("boolean");
    const decimal = await program(
      'number "n" {\n prompt = "N"\n}\nvar "probe" {\n expression = 1\n}',
    );
    expect(typeOf(decimal, "n.value")).toBe("number | null");
  });

  it("reject members they do not have", async () => {
    const p = await program(
      'text "t" {\n prompt = "T"\n}\nvar "probe" {\n type = "text"\n expression = t.selected\n}',
    );
    expect(verifyProgram(p).lowCount).toBeGreaterThan(0);
  });

  it("require a nonempty prompt and a list maximum", async () => {
    for (const source of [
      'text "t" {\n optional = true\n}',
      'textList "l" {\n prompt = "L"\n}',
      'numberList "l" {\n prompt = "L"\n}',
    ])
      expect((await compileHcl(source)).error).toMatch(
        /requires (prompt|maxEntries)/,
      );
    expect(await schemaIssues('date "d" {\n prompt = " "\n}')).toEqual([
      [[0, "prompt"], "date.prompt must contain nonempty content"],
    ]);
  });

  it("reject inconsistent limits", async () => {
    expect(
      await schemaIssues(
        'text "t" {\n prompt = "T"\n minLength = 5\n maxLength = 2\n}',
      ),
    ).toEqual([[[0, "minLength"], "minLength must not exceed maxLength"]]);
    expect(
      await schemaIssues(
        'number "n" {\n prompt = "N"\n integer = true\n min = 0.5\n max = 0\n}',
      ),
    ).toEqual([
      [[0, "min"], "min must not exceed max"],
      [[0, "min"], "min must be a whole number when integer = true"],
    ]);
    expect(
      await schemaIssues(
        'textList "l" {\n prompt = "L"\n minEntries = 3\n maxEntries = 2\n}',
      ),
    ).toEqual([[[0, "minEntries"], "minEntries must not exceed maxEntries"]]);
    expect(
      await schemaIssues('numberList "l" {\n prompt = "L"\n maxEntries = 0\n}'),
    ).toEqual([
      [[0, "maxEntries"], "Too small: expected number to be >0"],
      [[0, "minEntries"], "minEntries must not exceed maxEntries"],
    ]);
    expect(
      await schemaIssues(
        'numberList "l" {\n prompt = "L"\n maxEntries = 3\n integer = true\n min = 10\n max = 2.5\n}',
      ),
    ).toEqual([
      [[0, "min"], "min must not exceed max"],
      [[0, "max"], "max must be a whole number when integer = true"],
    ]);
    expect(
      await schemaIssues('text "t" {\n prompt = "T"\n format = "zip"\n}'),
    ).toEqual([
      [[0, "format"], 'Invalid option: expected one of "email"|"phone"|"url"'],
    ]);
  });

  it("accept only the messages whose failure can occur on the element", async () => {
    expect(
      await schemaIssues(
        'number "n" {\n prompt = "N"\n messages = { length = "Too long." }\n}',
      ),
    ).toEqual([[[0, "messages"], 'Unrecognized key: "length"']]);
    expect(
      await schemaIssues(
        'text "t" {\n prompt = "T"\n messages = { range = "Out of range." }\n}',
      ),
    ).toEqual([[[0, "messages"], 'Unrecognized key: "range"']]);
    expect(
      await schemaIssues(
        'textList "l" {\n prompt = "L"\n maxEntries = 2\n messages = { required = "a", length = "c", format = "d" }\n}',
      ),
    ).toEqual([]);
    expect(
      await schemaIssues(
        'textList "l" {\n prompt = "L"\n maxEntries = 2\n messages = { range = "b" }\n}',
      ),
    ).toEqual([[[0, "messages"], 'Unrecognized key: "range"']]);
  });

  it("keep opt-outs distinct and shaped like choices", async () => {
    expect(
      await schemaIssues(
        'text "t" {\n prompt = "T"\n optOut = [{ value = "dk", label = "A" }, { value = "dk", label = "B" }]\n}',
      ),
    ).toEqual([
      [
        [0, "optOut", 1, "value"],
        "optOut values must be unique by type and value",
      ],
    ]);
    expect(
      await schemaIssues(
        'text "t" {\n prompt = "T"\n optOut = [{ code = "dk", label = "A" }]\n}',
      ),
    ).toEqual([
      [[0, "optOut", 0, "value"], "Invalid input"],
      [[0, "optOut", 0], 'Unrecognized key: "code"'],
    ]);
  });

  it("reject a pattern outside the portable subset", async () => {
    const p = await program(
      'text "t" {\n prompt = "T"\n pattern = "(?<=A)[0-9]+"\n}',
    );
    expect(findings(p)).toEqual([
      [
        "program[0].pattern",
        "low",
        "pattern uses a lookbehind at position 1, which is outside the portable pattern subset",
      ],
    ]);
  });

  it("check literal date and time bounds at the element's precision", async () => {
    const p = await program(
      [
        'date "a" {\n prompt = "A"\n min = "2024-02-30"\n max = "2024"\n}',
        'date "b" {\n prompt = "B"\n precision = "year"\n min = "2025"\n max = "2024"\n}',
        'time "c" {\n prompt = "C"\n min = "24:00"\n max = "12:00:00"\n}',
        'time "d" {\n prompt = "D"\n precision = "hour"\n min = "06"\n max = "18"\n}',
      ].join("\n"),
    );
    expect(findings(p)).toEqual([
      [
        "program[0].max",
        "low",
        '"2024" is not a date at day precision; write it as "2024-05-31"',
      ],
      ["program[0].min", "low", '"2024-02-30" is not a valid date'],
      ["program[1].min", "low", "min must not be later than max"],
      [
        "program[2].max",
        "low",
        '"12:00:00" is not a time at minute precision; write it as "13:45"',
      ],
      ["program[2].min", "low", '"24:00" is not a valid time'],
    ]);
  });

  it("take a computed whole number, rounded or worked out from whole numbers, as the default of a question that takes whole numbers", async () => {
    const p = await program(
      [
        'number "price" {\n prompt = "Price"\n}',
        'number "seats" {\n prompt = "Seats"\n integer = true\n}',
        'number "a" {\n prompt = "A"\n integer = true\n default = round(price.value * 3)\n}',
        'number "b" {\n prompt = "B"\n integer = true\n default = price.value != null ? round(price.value * 3) : null\n}',
        'number "c" {\n prompt = "C"\n integer = true\n default = price.value * 3\n}',
        'number "d" {\n prompt = "D"\n integer = true\n default = round(price.value, 1)\n}',
        'number "e" {\n prompt = "E"\n integer = true\n default = seats.value * 12\n}',
        'number "f" {\n prompt = "F"\n integer = true\n default = seats.value != null ? -seats.value + round(price.value) * 12 : null\n}',
        'number "g" {\n prompt = "G"\n integer = true\n default = seats.value / 2\n}',
      ].join("\n"),
    );
    const hint =
      "expression produces number but this field expects integer | null. Only a whole number fits: give one with `round(…)`, as in `round(price.value * seats.value)`";
    expect(findings(p)).toEqual([
      ["program[4].default", "low", hint],
      ["program[5].default", "low", hint],
      ["program[8].default", "low", hint],
    ]);
  });

  it("check a literal default against the element's limits", async () => {
    const p = await program(
      [
        'number "a" {\n prompt = "A"\n integer = true\n min = 1\n max = 5\n default = 2.5\n}',
        'number "b" {\n prompt = "B"\n max = 5\n default = 6\n}',
        'text "c" {\n prompt = "C"\n pattern = "[0-9]+"\n maxLength = 3\n default = "12a"\n}',
        'textList "d" {\n prompt = "D"\n minEntries = 2\n maxEntries = 3\n default = ["x"]\n}',
        'numberList "e" {\n prompt = "E"\n maxEntries = 1\n integer = true\n default = [1.5, 2]\n}',
        'date "f" {\n prompt = "F"\n precision = "minute"\n default = "2024-05-31"\n}',
        'numberList "g" {\n prompt = "G"\n maxEntries = 3\n min = 0\n max = 10\n default = [4, 11]\n}',
      ].join("\n"),
    );
    expect(findings(p)).toEqual([
      [
        "program[0].default",
        "low",
        "expression produces number but this field expects integer | null",
      ],
      ["program[1].default", "low", "default 6 is outside min and max"],
      ["program[2].default", "low", 'default "12a" does not match pattern'],
      ["program[3].default", "low", "default has 1 entries; minEntries is 2"],
      [
        "program[4].default",
        "low",
        "default has 2 entries; maxEntries is 1",
        "expression produces Array<number | integer> but this field expects Array<integer> | null",
      ],
      [
        "program[5].default",
        "low",
        'default "2024-05-31" is not a date at minute precision; write it as "2024-05-31T13:45"',
      ],
      ["program[6].default", "low", "default 11 is outside min and max"],
    ]);
  });

  it("make placeholder, messages and opt-out labels translatable", async () => {
    const p = await program(all);
    expect(
      translatableFields(p)
        .filter((f) => f.element === "email" || f.element === "age")
        .map((f) => [f.element, f.field]),
    ).toEqual([
      ["email", "prompt"],
      ["email", "placeholder"],
      ["email", "messages.required"],
      ["email", "messages.length"],
      ["email", "messages.format"],
      ["age", "prompt"],
      ["age", "optOut.refused.label"],
      ["age", "optOut.98.label"],
      ["age", "messages.range"],
    ]);
  });
});

describe("validation rules", () => {
  it("hold an expression and an optional message, on every element that has them", async () => {
    const p = await program(
      'number "n" {\n prompt = "N"\n validation = [{ expression = n.value != 13, message = "Not 13." }]\n}\nradio "r" {\n prompt = "R"\n choices = [{ value = 1, label = "One" }]\n validation = [{ expression = r.value != n.value }]\n}',
    );
    expect(p[0]).toMatchObject({
      validation: [{ expression: "n.value != 13", message: "Not 13." }],
    });
    expect(p[1]).toMatchObject({
      validation: [{ expression: "r.value != n.value" }],
    });
    expect(findings(p)).toEqual([]);
    expect(await program(serializeProgramToHcl(p))).toEqual(p);
  });

  it("have no other form", async () => {
    expect(
      await schemaIssues(
        'number "n" {\n prompt = "N"\n validation = [{ kind = "expression", expression = n.value > 0 }]\n}',
      ),
    ).toEqual([[[0, "validation", 0], 'Unrecognized key: "kind"']]);
    expect(
      await schemaIssues(
        'text "t" {\n prompt = "T"\n validation = [{ message = "No rule." }]\n}',
      ),
    ).toEqual([
      [
        [0, "validation", 0, "expression"],
        "Invalid input: expected string, received undefined",
      ],
    ]);
    expect(
      (await compileHcl('text "t" {\n prompt = "T"\n validation = 1\n}')).error,
    ).toContain('text "t" validation must be a list');
  });
});
