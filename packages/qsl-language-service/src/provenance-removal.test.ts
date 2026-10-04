import { describe, it, expect } from "vitest";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService, hclAttributesForKind } from "./index.ts";
const service = createLanguageService(parse);
describe("questionnaire provenance authoring boundary", () => {
  it("removes provenance from resource field completion but retains asset sources", () => {
    for (const kind of [
      "metadata",
      "terminationReason",
      "page",
      "scalar",
      "oneOf",
      "choiceList",
      "group",
      "forEach",
      "compute",
    ])
      expect(hclAttributesForKind(kind).has("source"), kind).toBe(false);
    for (const kind of ["image", "video", "audio", "file"])
      expect(hclAttributesForKind(kind).has("source"), kind).toBe(true);
    const text = 'oneOf "Q" {\n  \n}';
    expect(
      service.completions(text, text.indexOf("  ") + 2).map((c) => c.label),
    ).not.toContain("source");
  });
  it("keeps exact HCL diagnostic ranges and reference navigation", async () => {
    const text =
      'page "Intro" {}\nscalar "Q" {\n page = Intro.id\n scalar = "text"\n prompt = "Question"\n when = Missing.value\n}';
    const diagnostics = (await service.diagnostics(text)).diagnostics;
    expect(
      diagnostics.some(
        (d) => d.range.start.line === 5 && d.message.includes("Missing"),
      ),
    ).toBe(true);
    expect(
      service.definition(text, text.indexOf("page = Intro.id") + 8)?.range
        .start,
    ).toEqual({ line: 0, character: 6 });
    expect(
      service.references(text, text.indexOf("page = Intro.id") + 8).length,
    ).toBe(2);
  });
});
