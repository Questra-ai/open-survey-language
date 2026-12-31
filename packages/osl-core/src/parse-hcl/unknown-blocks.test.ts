import { describe, expect, it } from "vitest";
import { scanUnknownResourceBlocks } from "./scanner.ts";

describe("scanUnknownResourceBlocks", () => {
  it("flags unknown top-level resource kinds", () => {
    const src = `
metadata {
  name = "Test"
}

question "Q1" {
  prompt = "How old are you?"
}
`;
    const unknown = scanUnknownResourceBlocks(src);
    expect(unknown).toHaveLength(1);
    expect(unknown[0]?.kind).toBe("question");
    expect(unknown[0]?.label).toBe("Q1");
  });

  it("flags a kind with a hyphen, at the top and inside a page", () => {
    const unknown = scanUnknownResourceBlocks(`
single-select "Q1" {
  prompt = "?"
}
page "P" {
  multi-select "Q2" {
    prompt = "?"
  }
}
`);
    expect(unknown.map(({ kind, label }) => [kind, label])).toEqual([
      ["single-select", "Q1"],
      ["multi-select", "Q2"],
    ]);
  });

  it("flags unknown kinds nested inside forEach", () => {
    const src = `
forEach "loop" {
  question "Q1" {
    prompt = "?"
  }
}
`;
    const unknown = scanUnknownResourceBlocks(src);
    expect(unknown).toHaveLength(1);
    expect(unknown[0]?.kind).toBe("question");
  });
});
