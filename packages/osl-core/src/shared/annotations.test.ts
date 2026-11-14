import { describe, expect, it } from "vitest";
import {
  AnnotationsSchema,
  ProgramSchema,
  RESOURCE_KINDS,
  compileHcl,
  isNamespacedAnnotationKey,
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
const scalar = (annotations: string) =>
  `scalar "age" {\n  scalar = "integer"\n  prompt = "Age?"\n  annotations = ${annotations}\n}\n`;

describe("freeform annotations", () => {
  it("preserves unknown annotations of every JSON value type in compiled output", async () => {
    const p = await program(
      scalar(
        '{\n    "ui/component" = "mannequin"\n    "vendor.example/unknown" = { depth = [1, 2.5, -3], on = true, off = false, none = null, text = "x" }\n    "a/list" = ["a", ["b"], {}]\n    "a/empty" = []\n  }',
      ),
    );
    expect(p[0]).toMatchObject({
      kind: "scalar",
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
page "intro" {}
image "logo" {
  source = "https://example.com/logo.png"
  mimeType = "image/png"
}
choiceList "options" {
  choices = [{ value = "a", label = "A" }, { value = "b", label = "B" }]
}
table "lookup" {
  rows = [{ code = "a", score = 1 }]
}
function "double" {
  returns = "number"
  param "n" {
    type = "number"
  }
  return = n * 2
}
oneOf "size" {
  page = intro.id
  prompt = "Which size fits? <img src=\\"\${logo.source}\\">"
  choices = [{ value = "s", label = "Small" }, { value = "m", label = "Medium" }]
}
compute "score" {
  type = "number"
  expression = double(1)
}
forEach "loop" {
  over = ["a", "b"]
  as = "item"
  scalar "why" {
    scalar = "text"
    prompt = "Why \${item}?"
  }
}
group "closing" {
  present "thanks" {
    content = "<p>Thank you.</p>"
  }
}
terminationReason "done" {
  disposition = "complete"
}
quota "targets" {
  bucket "all" {
    when = true
    target = 5
  }
}
terminate "finish" {
  code = "done"
}
`;
    const plain = await program(source);
    const annotated = await program(
      source.replace(
        /^(\s*)((?:[A-Za-z]+ "[A-Za-z]+"|metadata) \{)(\}?)$/gm,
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
          "body" in rest && (rest.kind === "forEach" || rest.kind === "group")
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
      scalar('{ "a/b" = "cost $${amount} at 100%%{rate} and $5 {x}" }'),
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
      const result = await compileHcl(scalar(value));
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

    const source = scalar('{ component = "a", "my key" = 1, "ui/ok" = 2 }');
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
});
