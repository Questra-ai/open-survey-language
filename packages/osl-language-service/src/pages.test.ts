import { describe, expect, it } from "vitest";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "./index.ts";
import { documentSymbolsOsl, scanOslDocument } from "./language-service.ts";
const service = createLanguageService(parse);
const source = `page "about" {
  minSeconds = 5
  number "age" {
    prompt = "How old are you?"
    optional = true
  }
  text "city" {
    prompt = "Where do you live at \${age.value}?"
  }
}
text "later" {
  prompt = "Later"
  when = age.answered
}
`;
describe("page authoring", () => {
  it("verifies nested elements and reads them by their own names", async () => {
    expect((await service.diagnostics(source)).diagnostics).toEqual([]);
    const at = source.indexOf("age.answered") + 1;
    expect(service.definition(source, at)?.range.start).toEqual({
      line: 2,
      character: 10,
    });
    expect(
      service.references(source, at).map((r) => r.range.start.line),
    ).toEqual([2, 7, 12]);
    const member = source.indexOf("age.answered") + "age.".length;
    expect(service.completions(source, member).map((c) => c.label)).toContain(
      "answered",
    );
  });
  it("offers a page's own fields and elapsedSeconds, and no page field on elements", async () => {
    const page = 'page "P" {\n  \n}\n';
    expect(
      service
        .completions(page, page.indexOf("\n}"))
        .map((c) => c.label)
        .sort(),
    ).toEqual(["allowBack", "annotations", "minSeconds", "when"]);
    const probe =
      'page "P" {}\nvar "T" {\n  expression = P.elapsedSeconds\n}\n';
    expect((await service.diagnostics(probe)).diagnostics).toEqual([]);
    expect(
      service
        .completions(probe, probe.indexOf("P.") + 2)
        .map((c) => [c.label, c.detail.split(" — ")[0]]),
    ).toEqual([["elapsedSeconds", "number | null"]]);
    const element = 'page "P" {\n  radio "Q" {\n    \n  }\n}\n';
    const fields = service
      .completions(element, element.indexOf("\n  }"))
      .map((c) => c.label);
    expect(fields).toContain("prompt");
    expect(fields).not.toContain("page");
  });
  it("reports a page field on an element as unknown", async () => {
    const text = 'text "Q" {\n  page=about.id\n  prompt = "Q"\n}\n';
    expect(
      (await service.diagnostics(text)).diagnostics.map((d) => [
        d.code,
        d.message,
      ]),
    ).toEqual([["unknown-attribute", 'Unknown attribute "page" on text "Q".']]);
  });
  it("nests element symbols under their page", () => {
    const [page, later] = documentSymbolsOsl(scanOslDocument(source));
    expect(page?.name).toBe('page "about"');
    expect(page?.children?.map((child) => child.name)).toEqual([
      "minSeconds",
      'number "age"',
      'text "city"',
    ]);
    expect(later?.name).toBe('text "later"');
    expect(service.symbols(source).map((s) => s.name)).toEqual([
      'page "about"',
      'number "age"',
      'text "city"',
      'text "later"',
    ]);
  });
});
