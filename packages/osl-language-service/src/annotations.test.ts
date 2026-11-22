import { describe, expect, it } from "vitest";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "./index.ts";
const service = createLanguageService(parse);
const source = `scalar "age" {
  scalar = "integer"
  prompt = "How old are you?"
  annotations = {
    "ui/component" = "age"
    "ui/options" = { step = 1 }

  }
}
display "note" {
  content = "Thank you."
  when = age.answered

}
`;
describe("annotations authoring", () => {
  it("offers and documents the attribute on any block", async () => {
    expect((await service.diagnostics(source)).diagnostics).toEqual([]);
    const blank = source.indexOf("age.answered\n") + "age.answered\n".length;
    const field = service
      .completions(source, blank)
      .find((c) => c.label === "annotations");
    expect(field?.insertText).toBe("annotations = ");
    expect(field?.detail).toContain("Opaque key-value annotations");
    for (const kind of ["metadata", "page", "group", "forEach", "radio"])
      expect(
        service
          .completions(`${kind} "x" {\n\n}`, `${kind} "x" {\n`.length)
          .map((c) => c.label),
        kind,
      ).toContain("annotations");
    const hover = service.hover(source, source.indexOf("annotations") + 2);
    expect(hover?.markdown).toContain("**scalar.annotations**");
    expect(hover?.markdown).toContain("not interpolated");
  });

  it("treats annotation values as opaque: no completion, hover, definition or references", () => {
    const blank = source.indexOf("{ step = 1 }\n") + "{ step = 1 }\n".length;
    expect(service.completions(source, blank)).toEqual([]);
    expect(service.completions(source, source.indexOf('"age"\n') + 1)).toEqual(
      [],
    );
    const inside = source.indexOf('= "age"') + 4;
    expect(service.hover(source, inside)).toBeUndefined();
    expect(service.definition(source, inside)).toBeUndefined();
    expect(service.references(source, inside)).toEqual([]);
    // The real reference still resolves and ignores the annotation string.
    const reference = source.indexOf("age.answered") + 1;
    expect(service.definition(source, reference)).toBeDefined();
    expect(
      service.references(source, reference).map((r) => r.range.start.line),
    ).toEqual([0, 11]);
  });

  it("reports templates as errors and un-namespaced keys as warnings at exact spans", async () => {
    const template = source.replace('"age"\n', '"${age.value}"\n');
    const errors = (await service.diagnostics(template)).diagnostics;
    expect(errors.map((d) => [d.severity, d.code])).toEqual([
      ["error", "parse"],
    ]);
    expect(template.slice(errors[0]!.start, errors[0]!.end)).toBe("${");

    const bare = source.replace('"ui/component"', "component");
    const warnings = (await service.diagnostics(bare)).diagnostics;
    expect(warnings.map((d) => [d.severity, d.code])).toEqual([
      ["warning", "medium"],
    ]);
    expect(bare.slice(warnings[0]!.start, warnings[0]!.end)).toBe("component");
  });
});
