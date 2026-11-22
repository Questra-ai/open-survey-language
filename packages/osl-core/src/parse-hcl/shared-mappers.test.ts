import { describe, expect, it } from "vitest";
import { mapChoiceSource, readElementFields } from "./shared-mappers.ts";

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

describe("readElementFields", () => {
  it("reads typed page references", () => {
    expect(readElementFields({ page: "${Intro.id}" })).toEqual({
      page: { kind: "resourceReference", targetKind: "page", name: "Intro" },
    });
    expect(() => readElementFields({ page: "Intro" })).toThrow(
      /native page identity reference/,
    );
  });
});
