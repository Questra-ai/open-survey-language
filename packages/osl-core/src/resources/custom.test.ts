import { describe, expect, it } from "vitest";
import {
  compileHcl,
  ProgramSchema,
  referencedFiles,
  serializeProgramToHcl,
  translatableFields,
  verifyProgram,
  type Program,
} from "../index.ts";
import { buildResourceScopes } from "./scopes.ts";
import { customOutputsJsonSchema, outputSchemaIssues } from "./custom.ts";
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
/** A `custom` whose outputs are `outputs`, read by nothing. */
function withOutputs(outputs: string) {
  return program(
    `custom "Q5" {\n component = "acme/widget"\n outputs = {\n${outputs}\n }\n}`,
  );
}

const shelf = `radio "S1" {
  prompt  = "Which shelf layout?"
  choices = [{ value = 1, label = "Full" }, { value = 2, label = "Compact" }]
}
custom "Q5" {
  prompt       = "Click on up to three products that catch your eye."
  instructions = "Take your time. There are no right or wrong answers."
  component    = "acme/heatmap-click"
  when         = S1.value != 2

  props = {
    image     = S1.value == 1 ? file("shelf-full.png").url : file("shelf-compact.png").url
    maxClicks = 3
    caption   = "Shelf"
  }

  outputs = {
    count   = { type = "integer", minimum = 0, maximum = 3 }
    regions = { type = "array", items = { type = "string" } }
    clicks  = { type = "array" }
    first   = {
      type       = "object"
      properties = { x = { type = "number" }, y = { type = "number" }, tag = { type = "string", enum = ["a", "b"] } }
      required   = ["x", "y"]
    }
  }

  validation = [
    { expression = length(Q5.clicks) == Q5.count },
    { expression = Q5.count > 0, message = "Please click at least one product." }
  ]
  messages = { required = "Please click on the shelf." }
}
var "sawOurBrand" {
  expression = contains(Q5.regions, "acme")
}
`;

describe("custom", () => {
  it("compiles, verifies cleanly and round-trips through HCL", async () => {
    const p = await program(shelf);
    expect(p[1]).toEqual({
      kind: "custom",
      name: "Q5",
      component: "acme/heatmap-click",
      prompt: "Click on up to three products that catch your eye.",
      instructions: "Take your time. There are no right or wrong answers.",
      when: "S1.value != 2",
      props: {
        image:
          'S1.value == 1 ? file("shelf-full.png").url : file("shelf-compact.png").url',
        maxClicks: "3",
        caption: '"Shelf"',
      },
      outputs: {
        count: { type: "integer", minimum: 0, maximum: 3 },
        regions: { type: "array", items: { type: "string" } },
        clicks: { type: "array" },
        first: {
          type: "object",
          properties: {
            x: { type: "number" },
            y: { type: "number" },
            tag: { type: "string", enum: ["a", "b"] },
          },
          required: ["x", "y"],
        },
      },
      validation: [
        { expression: "length(Q5.clicks) == Q5.count" },
        {
          expression: "Q5.count > 0",
          message: "Please click at least one product.",
        },
      ],
      messages: { required: "Please click on the shelf." },
    });
    expect(findings(p)).toEqual([]);
    expect(await program(serializeProgramToHcl(p))).toEqual(p);
  });

  it("needs a component and outputs; prompt and the rest are optional", async () => {
    expect((await compileHcl('custom "Q5" {\n outputs = {}\n}')).error).toMatch(
      'custom "Q5" requires component',
    );
    expect(
      (await compileHcl('custom "Q5" {\n component = "acme/w"\n}')).error,
    ).toMatch('custom "Q5" requires outputs');
    const minimal = await program(
      'custom "Q5" {\n component = "acme/w"\n outputs = { done = { type = "string" } }\n optional = true\n}',
    );
    expect(minimal[0]).toEqual({
      kind: "custom",
      name: "Q5",
      component: "acme/w",
      outputs: { done: { type: "string" } },
      optional: true,
    });
    expect(findings(minimal)).toEqual([]);
  });

  it("rejects a malformed component, empty outputs, a blank prompt and other messages", async () => {
    expect(
      await schemaIssues(
        'custom "Q5" {\n component = "heat map"\n prompt = " "\n outputs = {}\n messages = { range = "Out of range." }\n}',
      ),
    ).toEqual([
      [[0, "component"], "component must be a name without spaces"],
      [[0, "outputs"], "custom outputs must declare at least one output"],
      [[0, "prompt"], "custom.prompt must contain nonempty content"],
      [[0, "messages"], 'Unrecognized key: "range"'],
    ]);
  });

  it("reserves answered, presented and elapsedSeconds, which every custom element has", async () => {
    expect(
      await schemaIssues(
        'custom "Q5" {\n component = "acme/w"\n outputs = {\n  answered = { type = "string" }\n  presented = { type = "string" }\n  elapsedSeconds = { type = "number" }\n }\n}',
      ),
    ).toEqual([
      [
        [0, "outputs", "answered"],
        'an output cannot be named "answered": every custom element has `.answered`',
      ],
      [
        [0, "outputs", "presented"],
        'an output cannot be named "presented": every custom element has `.presented`',
      ],
      [
        [0, "outputs", "elapsedSeconds"],
        'an output cannot be named "elapsedSeconds": every custom element has `.elapsedSeconds`',
      ],
    ]);
  });

  it("types each declared output from its schema, null until answered", async () => {
    const p = await program(shelf);
    expect(typeOf(p, "Q5.count")).toBe("integer | null");
    expect(typeOf(p, "Q5.regions")).toBe("Array<string> | null");
    expect(typeOf(p, "Q5.clicks")).toBe("Array<unknown> | null");
    expect(typeOf(p, "Q5.first")).toBe(
      "{ tag?: string, x: number, y: number, … } | null",
    );
    expect(typeOf(p, "Q5.first.x")).toBe("number");
    expect(typeOf(p, "Q5.answered")).toBe("boolean");
    expect(typeOf(p, "Q5.presented")).toBe("boolean");
  });

  it("types a boolean output as boolean, inside objects and lists too", async () => {
    const p = await program(
      `${shelf}custom "Q6" {
  component = "acme/consent"
  outputs = {
    agreed = { type = "boolean" }
    flags  = { type = "array", items = { type = "boolean" } }
    detail = {
      type       = "object"
      properties = { ok = { type = "boolean" } }
      required   = ["ok"]
    }
  }
}
var "proceed" {
  type       = "boolean"
  expression = Q6.agreed == true && Q6.detail.ok
}
var "count" {
  type       = "number"
  expression = Q6.agreed
}
`,
    );
    expect(typeOf(p, "Q6.agreed")).toBe("boolean | null");
    expect(typeOf(p, "Q6.flags")).toBe("Array<boolean> | null");
    expect(typeOf(p, "Q6.detail.ok")).toBe("boolean");
    expect(findings(p)).toEqual([
      [
        "program[5].expression",
        "low",
        "expression produces boolean | null but this field expects number | null",
      ],
    ]);
    expect(
      customOutputsJsonSchema(
        p[3] as Parameters<typeof customOutputsJsonSchema>[0],
      ).properties,
    ).toMatchObject({ agreed: { type: "boolean" } });
  });

  it("checks later expressions against the declared types", async () => {
    const p = await program(
      shelf +
        'var "label" {\n type = "text"\n expression = Q5.count\n}\nvar "many" {\n type = "number"\n expression = Q5.regions\n}\nvar "fine" {\n type = "number"\n expression = Q5.count * 2\n}',
    );
    expect(findings(p)).toEqual([
      [
        "program[3].expression",
        "low",
        "expression produces integer | null but this field expects string | null",
      ],
      [
        "program[4].expression",
        "low",
        "expression produces Array<string> | null but this field expects number | null",
      ],
    ]);
  });

  it("rejects reading an output it does not declare, including value", async () => {
    const p = await program(
      shelf +
        'var "missing" {\n expression = Q5.heat\n}\nskip "s" {\n when = Q5.value == 1\n to   = Q9\n}\ndisplay "Q9" {\n content = "Clicked ${Q5.count} times; heat ${Q5.heat}."\n when = Q5.answered && Q5.presented\n}',
    );
    expect(findings(p)).toEqual([
      [
        "program[3].expression",
        "low",
        'expression references "Q5.heat" but custom "Q5" declares no output "heat"',
      ],
      [
        "program[4].when",
        "low",
        'expression references "Q5.value" but custom "Q5" declares no output "value"',
      ],
      [
        "program[5].content",
        "low",
        'expression references "Q5.heat" but custom "Q5" declares no output "heat"',
      ],
    ]);
  });

  it("is a skip target and a group, page and loop member like other questions", async () => {
    const p = await program(
      [
        'radio "S1" {\n prompt = "Skip?"\n choices = [{ value = 1, label = "Yes" }, { value = 2, label = "No" }]\n}',
        'skip "jump" {\n when = S1.value == 1\n to   = Q5\n}',
        'group "block" {\n custom "Q5" {\n  component = "acme/w"\n  outputs = { done = { type = "string" } }\n }\n}',
        'page "shelfPage" {\n custom "Q6" {\n  component = "acme/w"\n  outputs = { done = { type = "string" } }\n }\n}',
        'forEach "brands" {\n over = S1.choices\n custom "Q7" {\n  component = "acme/w"\n  props = { logo = file("logo-${brands.item.value}.png").url }\n  outputs = { done = { type = "string" } }\n }\n}',
      ].join("\n"),
    );
    expect(findings(p)).toEqual([]);
  });

  it("finds the files its props name and keeps props out of translation", async () => {
    const p = await program(shelf);
    expect(referencedFiles(p)).toEqual({
      files: [
        { name: "shelf-full.png", path: 'program[1].props["image"]' },
        { name: "shelf-compact.png", path: 'program[1].props["image"]' },
      ],
      findings: [],
    });
    expect(
      translatableFields(p)
        .filter((f) => f.element === "Q5")
        .map((f) => f.field),
    ).toEqual([
      "prompt",
      "instructions",
      "validation.1.message",
      "messages.required",
    ]);
  });

  it("checks prop expressions like any other", async () => {
    const p = await program(
      'custom "Q5" {\n component = "acme/w"\n props = { image = file(Q0.value).url, seed = Q9.value }\n outputs = { done = { type = "string" } }\n}',
    );
    expect(findings(p)).toEqual([
      [
        'program[0].props["image"]',
        "low",
        'expression references undeclared identifier "Q0"',
        "the argument of file() must be a string literal, so that every file name is known before the survey runs; an answer, a received value or a computation cannot name a file",
      ],
      [
        'program[0].props["seed"]',
        "medium",
        'expression references undeclared identifier "Q9"',
      ],
    ]);
  });

  it("gives a host one JSON Schema for everything it returns", async () => {
    const p = await program(shelf);
    const custom = p[1] as Extract<Program[number], { kind: "custom" }>;
    expect(customOutputsJsonSchema(custom)).toEqual({
      type: "object",
      properties: custom.outputs,
      // hcl2json reads an object's keys in sorted order.
      required: ["clicks", "count", "first", "regions"],
      additionalProperties: false,
    });
    // A copy: changing it does not change the element.
    const copy = customOutputsJsonSchema(custom) as {
      properties: Record<string, { type: string }>;
    };
    copy.properties.count!.type = "string";
    expect(custom.outputs.count).toEqual({
      type: "integer",
      minimum: 0,
      maximum: 3,
    });
  });
});

describe("custom output schemas", () => {
  it("accept the subset, loosely or in full", async () => {
    const p = await withOutputs(
      [
        'a = { type = "string", minLength = 1, maxLength = 9, enum = ["x", "y"] }',
        'b = { type = "integer", minimum = -1, maximum = 1, enum = [0, 1] }',
        'c = { type = "number", minimum = 0.5 }',
        'd = { type = "array", minItems = 1, maxItems = 3, items = { type = "object" } }',
        'e = { type = "object" }',
        'f = { type = "object", properties = { g = { type = "array", items = { type = "integer" } } }, required = ["g"] }',
      ].join("\n"),
    );
    expect(findings(p)).toEqual([]);
  });

  it("reject every keyword outside the subset, at that keyword", async () => {
    const rejected = [
      ["pattern", '"^[a-z]+$"'],
      ["format", '"email"'],
      ["const", '"x"'],
      ["default", '"x"'],
      ["additionalProperties", "false"],
      ["exclusiveMinimum", "0"],
      ["multipleOf", "2"],
      ["uniqueItems", "true"],
      ["oneOf", '[{ type = "string" }]'],
      ["description", '"A note."'],
    ];
    const p = await withOutputs(
      rejected
        .map(
          ([keyword, value]) =>
            `${keyword}Out = { type = "string", ${keyword} = ${value} }`,
        )
        .join("\n"),
    );
    expect(findings(p)).toEqual(
      rejected
        .map(([keyword]) => [
          `program[0].outputs["${keyword}Out"]["${keyword}"]`,
          "low",
          `"${keyword}" is not a keyword an output schema may use; use type, properties, required, items, enum, minimum, maximum, minItems, maxItems, minLength or maxLength`,
        ])
        .sort(([a], [b]) => (a! < b! ? -1 : 1)),
    );
  });

  it("reject a missing or unknown type", async () => {
    const p = await withOutputs(
      'a = { enum = ["x"] }\nb = { type = "null" }\nc = { type = ["string", "null"] }',
    );
    expect(findings(p)).toEqual([
      [
        'program[0].outputs["a"]',
        "low",
        "an output schema needs a type: string, integer, number, boolean, array or object",
      ],
      [
        'program[0].outputs["b"]["type"]',
        "low",
        "type must be string, integer, number, boolean, array or object",
      ],
      [
        'program[0].outputs["c"]["type"]',
        "low",
        "type must be string, integer, number, boolean, array or object",
      ],
    ]);
  });

  it("reject a keyword on a type it does not apply to", async () => {
    const p = await withOutputs(
      [
        'a = { type = "string", minimum = 1 }',
        'b = { type = "integer", maxLength = 2 }',
        'c = { type = "array", properties = {} }',
        'd = { type = "object", items = { type = "string" } }',
        'e = { type = "array", enum = [[1]] }',
        'f = { type = "boolean", enum = [true] }',
        'g = { type = "boolean", minimum = 0 }',
      ].join("\n"),
    );
    expect(findings(p)).toEqual([
      [
        'program[0].outputs["a"]["minimum"]',
        "low",
        "minimum applies only to integer or number schemas, not string",
      ],
      [
        'program[0].outputs["b"]["maxLength"]',
        "low",
        "maxLength applies only to string schemas, not integer",
      ],
      [
        'program[0].outputs["c"]["properties"]',
        "low",
        "properties applies only to object schemas, not array",
      ],
      [
        'program[0].outputs["d"]["items"]',
        "low",
        "items applies only to array schemas, not object",
      ],
      [
        'program[0].outputs["e"]["enum"]',
        "low",
        "enum applies only to string, integer or number schemas, not array",
      ],
      [
        'program[0].outputs["f"]["enum"]',
        "low",
        "enum applies only to string, integer or number schemas, not boolean",
      ],
      [
        'program[0].outputs["g"]["minimum"]',
        "low",
        "minimum applies only to integer or number schemas, not boolean",
      ],
    ]);
  });

  it("check keyword values, bounds and nested schemas", () => {
    expect(
      outputSchemaIssues(
        {
          type: "object",
          properties: {
            n: { type: "integer", minimum: 5, maximum: 1, enum: [1.5, 2, 2] },
            s: { type: "string", minLength: -1, maxLength: "3" },
            l: { type: "array", items: [{ type: "string" }], minItems: 2.5 },
            o: { type: "object", properties: [], required: "n" },
          },
          required: ["n", "missing"],
        },
        ["out"],
      ),
    ).toEqual([
      {
        keys: ["out", "properties", "n", "enum"],
        reason: "enum value 1.5 is not a whole number",
      },
      {
        keys: ["out", "properties", "n", "enum"],
        reason: "enum lists 2 more than once",
      },
      {
        keys: ["out", "properties", "n", "minimum"],
        reason: "minimum must not exceed maximum",
      },
      {
        keys: ["out", "properties", "s", "minLength"],
        reason: "minLength must be a whole number of at least 0",
      },
      {
        keys: ["out", "properties", "s", "maxLength"],
        reason: "maxLength must be a whole number of at least 0",
      },
      {
        keys: ["out", "properties", "l", "items"],
        reason:
          'an output schema must be an object such as `{ type = "string" }`',
      },
      {
        keys: ["out", "properties", "l", "minItems"],
        reason: "minItems must be a whole number of at least 0",
      },
      {
        keys: ["out", "properties", "o", "properties"],
        reason: "properties must map each property name to its schema",
      },
      {
        keys: ["out", "properties", "o", "required"],
        reason: "required must be a list of property names",
      },
      {
        keys: ["out", "required"],
        reason: 'required names "missing", which properties does not declare',
      },
    ]);
  });
});
