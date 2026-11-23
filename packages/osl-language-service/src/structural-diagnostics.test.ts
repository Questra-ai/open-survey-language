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

  it("reports when on var as unknown", () => {
    const text = 'var "adult" {\n  when = true\n  expression = 1\n}\n';
    expect(
      structuralDiagnostics(text).map((item) => [item.code, item.message]),
    ).toEqual([
      ["unknown-attribute", 'Unknown attribute "when" on var "adult".'],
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

  it("reports an attribute written outside any element", () => {
    const text = `stray = "value"

metadata {
  name = "Survey"
}

number "age" {
  prompt = "How old are you?"
}
limit = 3
`;
    const index = createTextIndex(text);
    expect(
      structuralDiagnostics(text).map((item) => [
        item.code,
        item.severity,
        item.message,
        text.slice(
          index.offsetAt(item.range.start),
          index.offsetAt(item.range.end),
        ),
      ]),
    ).toEqual([
      [
        "unknown-attribute",
        "error",
        'Attribute "stray" is outside any element. A survey is made of elements; write the attribute inside the element it belongs to.',
        "stray",
      ],
      [
        "unknown-attribute",
        "error",
        'Attribute "limit" is outside any element. A survey is made of elements; write the attribute inside the element it belongs to.',
        "limit",
      ],
    ]);
  });

  it("does not take text inside elements, strings or comments for a top-level attribute", () => {
    const text = `# note = "a comment"
/* other = 1 */
metadata {
  name = "a = b"
}

page "intro" {
  minSeconds = 5

  display "welcome" {
    content = <<EOT
    total = 3
    EOT
    annotations = { "acme/theme" = "dark" }
  }
}

quota "sample" {
  cell "young" {
    when  = true
    limit = 10
  }
}
`;
    expect(structuralDiagnostics(text)).toEqual([]);
  });

  it.each(["radio", "checkbox", "rank"])(
    "reports a typed input's fields as unknown on %s and accepts order",
    (kind) => {
      const text = `${kind} "Q" {
  prompt = "Pick"
  order = "shuffle"
  choices = [{ value = 1, label = "A" }]
  placeholder = "Pick one"
  optOut = [{ value = "dk", label = "Don't know" }]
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
          `Unknown attribute "placeholder" on ${kind} "Q".`,
          "placeholder",
        ],
        [
          "unknown-attribute",
          `Unknown attribute "optOut" on ${kind} "Q".`,
          "optOut",
        ],
      ]);
    },
  );
});
