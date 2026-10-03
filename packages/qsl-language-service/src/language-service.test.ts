import { parse } from "@cdktf/hcl2json";
const parseQuestraDocument = (text: string) => parsePortable(text, {}, parse);
import { createTextIndex } from "@qsl/core/source";
import { describe, expect, it } from "vitest";
import {
  completeQuestra,
  definitionQuestra,
  hoverQuestra,
  parseQuestraDocument as parsePortable,
} from "./language-service.ts";

const VALID_HCL = `
metadata {
  name = "Smoke"
}

scalar "Q1" {
  prompt = "How old are you?"
  scalar = "number"
}

scalar "Q2" {
  when   = Q1.presented
  prompt = "Thanks"
  scalar = "text"
}
`;

describe("parseQuestraDocument", () => {
  it("compiles valid HCL into a program and source scan", async () => {
    const doc = await parseQuestraDocument(VALID_HCL);
    expect(doc.program?.map((resource) => resource.kind)).toEqual([
      "metadata",
      "scalar",
      "scalar",
    ]);
    expect(doc.scan.map((block) => block.label ?? block.kind)).toEqual([
      "metadata",
      "Q1",
      "Q2",
    ]);
    expect(doc.diagnostics).toEqual([]);
  });

  it("maps verifier findings onto the offending attribute range", async () => {
    const text = `
scalar "Q1" {
  when   = MissingQuestion.presented
  prompt = "?"
  scalar = "text"
}
`;
    const doc = await parseQuestraDocument(text);
    const diagnostic = doc.diagnostics.find((item) =>
      item.message.includes("MissingQuestion"),
    );
    expect(diagnostic?.source).toBe("questra-verify");
    expect(diagnostic?.range.start.line).toBe(2);
  });

  it("reports verifier diagnostics for undeclared identifiers", async () => {
    const text = `
scalar "S4a" {
  prompt = "State?"
  scalar = "text"
}

compute "Region" {
  type = "string"
  expression = regionFromState(S4a)
}
`;
    const doc = await parseQuestraDocument(text);
    const diagnostic = doc.diagnostics.find((item) =>
      item.message.includes("regionFromState"),
    );
    expect(diagnostic?.severity).toBe("error");
    expect(diagnostic?.message).toContain(
      'undeclared identifier "regionFromState"',
    );
  });

  it("reports unknown resource kinds and attributes from structural diagnostics", async () => {
    const text = `
metadata {
  name = "Smoke"
}

ask "Q1" {
  question = "How old are you?"
}
`;
    const doc = await parseQuestraDocument(text);
    const unknownKind = doc.diagnostics.find(
      (item) => item.code === "unknown-kind",
    );
    expect(unknownKind?.message).toContain("ask");
    expect(unknownKind?.severity).toBe("error");

    const textWithBadAttr = `
oneOf "Q1" {
  question = "Pick one"
  choices = {
    kind = "static"
    choices = [{ value = 1, label = "A" }]
  }
}
`;
    const attrDoc = await parseQuestraDocument(textWithBadAttr);
    const unknownAttr = attrDoc.diagnostics.find(
      (item) => item.code === "unknown-attribute",
    );
    expect(unknownAttr?.message).toContain("question");
    expect(unknownAttr?.severity).toBe("error");
  });

  it("maps HCL parser line/column errors to the reported source location", async () => {
    const text = `
metadata {
  name = "Bad"
}

compute "Broken" {
  type = "integer"
  expression = Choices.filter(c => c.enabled).map(c => c.value)
}
`;
    const doc = await parseQuestraDocument(text);
    const diagnostic = doc.diagnostics[0];
    expect(diagnostic?.source).toBe("questra-hcl");
    expect(diagnostic?.code).toBe("parse");
    expect(diagnostic?.range.start.line).toBe(
      positionOf(text, "Choices.filter").line,
    );
    expect(diagnostic?.range.start.character).toBeGreaterThan(20);
  });
});

describe("completeQuestra", () => {
  it("suggests resource kinds at top level", async () => {
    const doc = await parseQuestraDocument("\n");
    const completions = completeQuestra(doc, { line: 0, character: 0 });
    const labels = completions.map((item) => item.label);
    expect(labels).toContain("oneOf");
    expect(labels).toContain("manyOf");
    expect(labels).toContain("scalar");
    expect(labels).toContain("matrix");
    expect(labels).toContain("maxdiffPick");
    expect(labels).toContain("conjointPick");
    expect(labels).toContain("sample");
    expect(labels).toContain("cross");
  });

  it("suggests missing attributes inside a oneOf block", async () => {
    const text = `oneOf "Q1" {\n  \n}`;
    const doc = await parseQuestraDocument(text);
    const completions = completeQuestra(doc, { line: 1, character: 2 });
    expect(completions.map((item) => item.label)).toEqual(
      expect.arrayContaining(["prompt", "choices", "when"]),
    );
  });

  it("suggests in-scope identifiers inside expressions", async () => {
    const doc = await parseQuestraDocument(VALID_HCL);
    const position = positionOf(VALID_HCL, "Q1.presented");
    const completions = completeQuestra(doc, position);
    expect(completions.map((item) => item.label)).toContain("Q1");
    expect(completions.map((item) => item.label)).toContain("contains");
    expect(completions.map((item) => item.label)).not.toContain(
      "regionFromState",
    );
  });
});

describe("hoverQuestra", () => {
  it("shows resource-kind documentation", async () => {
    const doc = await parseQuestraDocument(VALID_HCL);
    const hover = hoverQuestra(doc, positionOf(VALID_HCL, 'scalar "Q1"'));
    expect(hover?.contents.value).toContain("Primitive-typed input");
  });
});

describe("definitionQuestra", () => {
  it("jumps from an identifier reference to its declaration label", async () => {
    const doc = await parseQuestraDocument(VALID_HCL);
    const location = definitionQuestra(
      doc,
      positionOf(VALID_HCL, "Q1.presented"),
    );
    expect(location?.range.start.line).toBe(5);
    expect(location?.range.start.character).toBe(8);
  });
});

function positionOf(text: string, needle: string) {
  const offset = text.indexOf(needle);
  if (offset === -1) throw new Error(`Could not find ${needle}`);
  return createTextIndex(text).positionAt(offset);
}
