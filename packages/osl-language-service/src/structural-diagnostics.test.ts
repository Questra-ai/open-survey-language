import { createTextIndex } from "@questra-ai/osl-core/source";
import { describe, expect, it } from "vitest";
import { structuralDiagnostics } from "./structural-diagnostics.ts";

const SYNTHETIC_STUDY = `forEach "Tasks" {
 over = Design.assigned
 as = "item"
 maxdiffPick "Preference" {
 prompt = "Pick most and least"
 items = item
 leftLabel = "Most"
 rightLabel = "Least"
 }
}`;

describe("structuralDiagnostics", () => {
  it("allows items on maxdiffPick inside forEach", () => {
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

  maxdiffPick "Q1" {
    prompt = "Pick most and least"
    items  = item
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
});
