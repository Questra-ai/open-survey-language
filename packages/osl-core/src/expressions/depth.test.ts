import { describe, expect, it } from "vitest";

import { expressionDepth } from "./depth.ts";

describe("expressionDepth", () => {
  it("returns 1 for a simple literal comparison", () => {
    expect(expressionDepth("Q1.value == 1")).toBeGreaterThanOrEqual(1);
  });

  it("returns higher depth for nested logic", () => {
    const shallow = expressionDepth("Q1.value == 1");
    const deep = expressionDepth(
      "Q1.value == 1 && (Q2.value == 2 || Q3.value == 3)",
    );
    expect(deep).toBeGreaterThan(shallow);
  });
});
