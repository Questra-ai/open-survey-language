import { createTextIndex } from "@questra-ai/osl-core/source";
import { describe, expect, it } from "vitest";
import { structuralDiagnostics } from "./structural-diagnostics.ts";

const SYNTHETIC_STUDY = `forEach "Tasks" {
 over = Design.tasks
 as = "item"
 maxdiff "Preference" {
 prompt = "Pick most and least"
 set = item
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

  it("maps unknown nested attributes to the attribute key", () => {
    const text = `
forEach "loop" {
  over = items
  as   = "item"

  maxdiff "Q1" {
    prompt = "Pick most and least"
    set    = item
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
