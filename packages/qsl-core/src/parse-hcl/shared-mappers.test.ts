import { describe, expect, it } from "vitest";
import { mapChoiceSource, readResourceTags } from "./shared-mappers.ts";

describe("mapChoiceSource", () => {
  it("wraps bare arrays as static ChoiceSource", () => {
    const source = mapChoiceSource([
      { value: 1, label: "Yes" },
      { value: 2, label: "No" },
    ]);
    expect(source).toEqual({
      kind: "static",
      choices: [
        { value: 1, label: "Yes" },
        { value: 2, label: "No" },
      ],
    });
  });

  it("includes got-type preview when RHS is not an object or array", () => {
    expect(() => mapChoiceSource("Q6")).toThrow(
      /ChoiceSource must be an object or array \(got string: "Q6"\)/,
    );
    expect(() => mapChoiceSource(true)).toThrow(
      /ChoiceSource must be an object or array \(got boolean: true\)/,
    );
  });
});

describe("readResourceTags", () => {
  it("reads fixed slot tags and ignores unknown slot values", () => {
    expect(readResourceTags({ slot: "screener", section: "intro" })).toEqual({
      slot: "screener",
      section: "intro",
    });
    expect(readResourceTags({ slot: "custom" })).toEqual({});
  });
});
