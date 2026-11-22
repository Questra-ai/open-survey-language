import { createTextIndex } from "@questra-ai/osl-core/source";
import { describe, expect, it } from "vitest";
import { structuralDiagnostics } from "./structural-diagnostics.ts";

const SYNTHETIC_STUDY = `forEach "Tasks" {
 over = Design.tasks
 maxdiff "Preference" {
 prompt = "Pick most and least"
 set = Tasks.item
 items = Claims.choices
 mostLabel = "Most"
 leastLabel = "Least"
 }
}`;

describe("structuralDiagnostics", () => {
  it("allows set and items on maxdiff inside forEach", () => {
    const diagnostics = structuralDiagnostics(SYNTHETIC_STUDY);
    expect(
      diagnostics.filter((item) => item.code === "unknown-attribute"),
    ).toEqual([]);
  });

  it("reports as on forEach as unknown", () => {
    const text = 'forEach "loop" {\n  over = [1]\n  as="item"\n}\n';
    expect(
      structuralDiagnostics(text).map((item) => [item.code, item.message]),
    ).toEqual([
      ["unknown-attribute", 'Unknown attribute "as" on forEach "loop".'],
    ]);
  });

  it("reports when on var, and input or noAnswer on a question, as unknown", () => {
    const text =
      'var "adult" {\n  when = true\n  expression = 1\n}\n' +
      'radio "Q1" {\n  prompt = "Pick"\n  choices = [{ value = 1, label = "One" }]\n' +
      '  input = { orderFrom = [1] }\n  noAnswer = { code = "dk", label = "Don\'t know" }\n}\n';
    expect(
      structuralDiagnostics(text).map((item) => [item.code, item.message]),
    ).toEqual([
      ["unknown-attribute", 'Unknown attribute "when" on var "adult".'],
      ["unknown-attribute", 'Unknown attribute "input" on radio "Q1".'],
      ["unknown-attribute", 'Unknown attribute "noAnswer" on radio "Q1".'],
    ]);
  });

  it("maps unknown nested attributes to the attribute key", () => {
    const text = `
forEach "loop" {
  over = items

  maxdiff "Q1" {
    prompt = "Pick most and least"
    set    = loop.item
    bogus  = true
  }
}
`;
    const diagnostics = structuralDiagnostics(text);
    const unknownAttr = diagnostics.find(
      (item) => item.code === "unknown-attribute",
    );
    expect(unknownAttr?.message).toContain("bogus");
    const index = createTextIndex(text);
    const offset = index.offsetAt(unknownAttr!.range.start);
    expect(text.slice(offset, offset + "bogus".length)).toBe("bogus");
  });

  it.each(["radio", "checkbox", "rank"])(
    "reports input and noAnswer as unknown on %s and accepts order",
    (kind) => {
      const text = `${kind} "Q" {
  prompt = "Pick"
  order = "shuffle"
  choices = [{ value = 1, label = "A" }]
  input = { randomize = true }
  noAnswer = { code = "dk", label = "Don't know" }
}`;
      const index = createTextIndex(text);
      expect(
        structuralDiagnostics(text).map((item) => [
          item.code,
          item.message,
          text.slice(
            index.offsetAt(item.range.start),
            index.offsetAt(item.range.end),
          ),
        ]),
      ).toEqual([
        [
          "unknown-attribute",
          `Unknown attribute "input" on ${kind} "Q".`,
          "input",
        ],
        [
          "unknown-attribute",
          `Unknown attribute "noAnswer" on ${kind} "Q".`,
          "noAnswer",
        ],
      ]);
    },
  );
});
