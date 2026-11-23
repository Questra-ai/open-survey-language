import { describe, expect, it } from "vitest";
import {
  AnnotationsSchema,
  ProgramSchema,
  RESOURCE_KINDS,
  OSL_ANNOTATION_KEYS,
  compileHcl,
  isDefinedAnnotationKey,
  isNamespacedAnnotationKey,
  isReservedAnnotationKey,
  serializeProgramToHcl,
  sourceRangeForProgramPath,
  verifyProgram,
  type Program,
} from "../index.ts";

async function program(source: string): Promise<Program> {
  const result = await compileHcl(source);
  expect(result.error).toBeUndefined();
  return ProgramSchema.parse(result.program);
}
const age = (annotations: string) =>
  `number "age" {\n  integer = true\n  prompt = "Age?"\n  annotations = ${annotations}\n}\n`;

describe("freeform annotations", () => {
  it("preserves unknown annotations of every JSON value type in compiled output", async () => {
    const p = await program(
      age(
        '{\n    "ui/component" = "mannequin"\n    "vendor.example/unknown" = { depth = [1, 2.5, -3], on = true, off = false, none = null, text = "x" }\n    "a/list" = ["a", ["b"], {}]\n    "a/empty" = []\n  }',
      ),
    );
    expect(p[0]).toMatchObject({
      kind: "number",
      annotations: {
        "ui/component": "mannequin",
        "vendor.example/unknown": {
          depth: [1, 2.5, -3],
          on: true,
          off: false,
          none: null,
          text: "x",
        },
        "a/list": ["a", ["b"], {}],
        "a/empty": [],
      },
    });
    const verified = verifyProgram(p);
    expect(verified.lowCount).toBe(0);
    expect(verified.mediumCount).toBe(0);
    // Canonical HCL → IR is stable, and compiled key order is deterministic.
    expect(await program(serializeProgramToHcl(p))).toEqual(p);
    expect(Object.keys(p[0]!.annotations!)).toEqual([
      "a/empty",
      "a/list",
      "ui/component",
      "vendor.example/unknown",
    ]);
  });

  it("is accepted on every resource kind and never changes the rest of the resource", async () => {
    const source = `metadata {
  name = "Annotated"
}
choiceList "options" {
  choices = [{ value = "a", label = "A" }, { value = "b", label = "B" }]
}
table "lookup" {
  rows = [{ code = "a", score = 1 }]
}
page "intro" {
  radio "size" {
    prompt = "Which size fits? ![Size chart](\${file("sizes.png").url})"
    choices = [{ value = "s", label = "Small" }, { value = "m", label = "Medium" }]
  }
}
var "score" {
  type = "number"
  expression = 1
}
forEach "loop" {
  over = ["a", "b"]
  text "why" {
    prompt = "Why \${loop.item}?"
  }
}
group "closing" {
  display "thanks" {
    content = "Thank you."
  }
}
outcome "done" {
  disposition = "complete"
}
quota "targets" {
  cell "all" {
    when = true
    limit = 5
  }
}
terminate "finish" {
  outcome = done
}
`;
    const plain = await program(source);
    const annotated = await program(
      source.replace(
        /^(\s*)((?:(?!cell )[A-Za-z]+ "[A-Za-z]+"|metadata) \{)(\}?)$/gm,
        (_all, pad: string, open: string, close: string) =>
          `${pad}${open}\n${pad}  annotations = { "test/mark" = "${open.split(" ")[0]}", when = "x > 1", default = "\$\${literal}" }\n${close}`,
      ),
    );
    const strip = (rs: Program): Program =>
      rs.map((r) => {
        const { annotations, ...rest } = r;
        expect(annotations, r.kind).toEqual({
          default: "${literal}",
          "test/mark": r.kind,
          when: "x > 1",
        });
        return (
          "body" in rest &&
          (rest.kind === "page" ||
            rest.kind === "forEach" ||
            rest.kind === "group")
            ? { ...rest, body: strip(rest.body) }
            : rest
        ) as Program[number];
      });
    expect(strip(annotated)).toEqual(plain);
    expect(await program(serializeProgramToHcl(annotated))).toEqual(annotated);
    // Same findings except the advisory key-convention warnings.
    const reasons = (p: Program) =>
      verifyProgram(p)
        .triage.flatMap((f) => f.reasons)
        .filter((reason) => !reason.includes("is not namespaced"));
    expect(reasons(annotated)).toEqual(reasons(plain));
    expect(verifyProgram(annotated).lowCount).toBe(0);
    for (const kind of RESOURCE_KINDS) {
      const shape = kind.schema as unknown as {
        shape?: Record<string, unknown>;
        options?: Array<{ shape: Record<string, unknown> }>;
      };
      const shapes = shape.shape
        ? [shape.shape]
        : (shape.options ?? []).map((o) => o.shape);
      expect(shapes.length, kind.kind).toBeGreaterThan(0);
      for (const s of shapes)
        expect(s, kind.kind).toHaveProperty("annotations");
    }
  });

  it("treats strings as literals: escapes round-trip and templates are rejected with a location", async () => {
    const p = await program(
      age('{ "a/b" = "cost $${amount} at 100%%{rate} and $5 {x}" }'),
    );
    expect(p[0]!.annotations).toEqual({
      "a/b": "cost ${amount} at 100%{rate} and $5 {x}",
    });
    const hcl = serializeProgramToHcl(p);
    expect(hcl).toContain(
      '"a/b" = "cost $${amount} at 100%%{rate} and $5 {x}"',
    );
    expect(await program(hcl)).toEqual(p);

    for (const [value, location] of [
      ['{ "a/b" = "You are ${age.value}" }', "survey.osl:4,36-38: "],
      ['{ "a/b" = "x %{ if true }y%{ endif }" }', "survey.osl:4,30-32: "],
      ['{ "a/b" = age.value }', "survey.osl:4,3-14: "],
      ['{ "a/b" = [{ deep = 1 + 2 }] }', "survey.osl:4,3-14: "],
      ['"mannequin"', "survey.osl:4,3-14: "],
      ['["ui/component"]', "survey.osl:4,3-14: "],
    ] as const) {
      const result = await compileHcl(age(value));
      expect(result.program, value).toBeUndefined();
      expect(result.error, value).toContain(
        `HCL compile error: ${location}annotations`,
      );
    }
  });

  it("stores strings that look like expressions or keys named like expression fields as plain data", async () => {
    const p = ProgramSchema.parse([
      {
        kind: "page",
        name: "intro",
        body: [],
        annotations: {
          when: "age.value > 1",
          expression: "${not.evaluated}",
          "a/quote": 'say "hi" \\ back\n\ttab',
          "a/control": "\u0001\u2028",
        },
      },
    ]);
    expect(verifyProgram(p).lowCount).toBe(0);
    expect(await program(serializeProgramToHcl(p))).toEqual(p);
  });

  it("recommends but does not require namespaced keys, with an exact key span", async () => {
    for (const key of ["ui/component", "vendor.example/a-b_c/d", "0/1"])
      expect(isNamespacedAnnotationKey(key), key).toBe(true);
    for (const key of ["component", "ui/", "/x", "ui//x", "my key/x", "ui/x y"])
      expect(isNamespacedAnnotationKey(key), key).toBe(false);
    expect(AnnotationsSchema.safeParse({ "": 1 }).success).toBe(false);
    expect(AnnotationsSchema.safeParse({ any: undefined }).success).toBe(false);

    const source = age('{ component = "a", "my key" = 1, "ui/ok" = 2 }');
    const p = await program(source);
    const verified = verifyProgram(p);
    expect(verified.lowCount).toBe(0);
    expect(verified.triage.map((f) => [f.path, f.level])).toEqual([
      ['program[0].annotations["component"]', "medium"],
      ['program[0].annotations["my key"]', "medium"],
    ]);
    const spans = verified.triage.map((f) => {
      const range = sourceRangeForProgramPath(source, f.path)!;
      return source
        .split("\n")
        [range.start.line]!.slice(range.start.character, range.end.character);
    });
    expect(spans).toEqual(["component", '"my key"']);
  });

  it("reserves the osl/ namespace for the keys the specification defines", async () => {
    expect(Object.keys(OSL_ANNOTATION_KEYS)).toEqual([
      "osl/widget",
      "osl/multiline",
      "osl/mask",
    ]);
    for (const key of ["osl/widget", "osl/x", "OSL/widget", "Osl/a/b"])
      expect(isReservedAnnotationKey(key), key).toBe(true);
    for (const key of ["osl", "oslx/widget", "acme/osl/widget", "/osl", "ui/x"])
      expect(isReservedAnnotationKey(key), key).toBe(false);
    expect(isDefinedAnnotationKey("osl/mask")).toBe(true);
    expect(isDefinedAnnotationKey("OSL/mask")).toBe(false);

    // Only the key is checked: any value, including an object, is accepted.
    const defined = `metadata {
  name = "Annotated"
  annotations = { "osl/widget" = "anything" }
}
display "note" {
  content = "Thanks."
  annotations = {
    "osl/widget"    = { name = "cardSort", props = { columns = 2, labels = ["a"] } }
    "osl/multiline" = true
    "osl/mask"      = "not-a-known-mask"
    "acme/osl"      = 1
  }
}
`;
    const accepted = verifyProgram(await program(defined));
    expect(accepted.lowCount).toBe(0);
    expect(accepted.mediumCount).toBe(0);

    // An unknown key under osl/, on any element including metadata, is an
    // error at the key, whatever its case.
    const source = defined
      .replace('"osl/widget" = "anything"', '"osl/widgets" = "anything"')
      .replace('"osl/mask" ', '"OSL/Mask" ')
      .replace('"acme/osl" ', "osl        ");
    const verified = verifyProgram(await program(source));
    expect(
      verified.triage.map((f) => [f.path, f.level, f.reasons[0]!.slice(0, 40)]),
    ).toEqual([
      [
        'program[0].annotations["osl/widgets"]',
        "low",
        'annotation key "osl/widgets" is not defi',
      ],
      [
        'program[1].annotations["OSL/Mask"]',
        "low",
        'annotation key "OSL/Mask" is not defined',
      ],
      [
        'program[1].annotations["osl"]',
        "medium",
        'annotation key "osl" is not namespaced; ',
      ],
    ]);
    expect(verified.triage[0]!.reasons).toEqual([
      'annotation key "osl/widgets" is not defined: the osl/ namespace is reserved for the keys the specification defines (osl/widget, osl/multiline, osl/mask). Use one of them, or a namespace of your own',
    ]);
    const spans = verified.triage.map((f) => {
      const range = sourceRangeForProgramPath(source, f.path)!;
      return source
        .split("\n")
        [range.start.line]!.slice(range.start.character, range.end.character);
    });
    expect(spans).toEqual(['"osl/widgets"', '"OSL/Mask"', "osl"]);
  });

  it("refuses a mask together with a format or pattern, on every text form", async () => {
    const element = (kind: string, rules: string, mask: boolean) => {
      const shape =
        kind === "textGrid"
          ? '  rows = [{ value = "a", label = "A" }]\n  columns = [{ value = "x", label = "X" }]\n'
          : kind === "textList"
            ? "  maxEntries = 2\n"
            : "";
      const annotations = mask
        ? '  annotations = { "osl/mask" = "zip" }\n'
        : "";
      return `${kind} "q" {\n  prompt = "Q"\n${shape}${rules}${annotations}}\n`;
    };
    const findings = async (source: string) => {
      const verified = verifyProgram(await program(source));
      return verified.triage.map((f) => [f.path, f.level, f.reasons]);
    };
    const conflict = (fields: string) => [
      [
        'program[0].annotations["osl/mask"]',
        "low",
        [
          `an element has "osl/mask" or a rule about the answer, not both: a mask only helps a respondent type and never checks the answer, so it can let a respondent type what ${fields} refuses. Keep one: ${fields} if the answer must take that form, "osl/mask" if it only helps typing`,
        ],
      ],
    ];
    for (const kind of ["text", "textGrid", "textList"]) {
      expect(
        await findings(element(kind, '  format = "phone"\n', true)),
        kind,
      ).toEqual(conflict("format"));
      expect(
        await findings(element(kind, '  pattern = "[0-9]{5}"\n', true)),
        kind,
      ).toEqual(conflict("pattern"));
      for (const [rules, mask] of [
        ["", true],
        ['  format = "phone"\n', false],
        ['  pattern = "[0-9]{5}"\n', false],
      ] as const)
        expect(await findings(element(kind, rules, mask)), kind).toEqual([]);
    }

    // Both rules with a mask: one finding, at the mask, naming both rules.
    const both = element(
      "text",
      '  format = "phone"\n  pattern = "[0-9]{5}"\n',
      true,
    );
    const verified = verifyProgram(await program(both));
    expect(verified.lowCount).toBe(1);
    expect(verified.triage[0]!.reasons[0]).toMatch(
      /what format and pattern refuse\. Keep one: format and pattern if/,
    );
    const range = sourceRangeForProgramPath(both, verified.triage[0]!.path)!;
    expect(
      both
        .split("\n")
        [range.start.line]!.slice(range.start.character, range.end.character),
    ).toBe('"osl/mask"');
  });

  it("is not accepted on a choice", async () => {
    const result = await compileHcl(`radio "pick" {
  prompt = "Pick one"
  choices = [
    { value = "a", label = "A", annotations = { "osl/widget" = "x" } },
    { value = "b", label = "B" }
  ]
}
`);
    expect(result.program).toBeUndefined();
    expect(result.error).toContain('Unknown attribute "annotations"');
  });
});
