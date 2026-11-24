import { describe, expect, it } from "vitest";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "./index.ts";
const service = createLanguageService(parse);
const source = `number "age" {
  integer = true
  prompt = "How old are you?"
  optional = true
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
    expect(hover?.markdown).toContain("**number.annotations**");
    expect(hover?.markdown).toContain("not interpolated");
  });

  it("treats annotation values as opaque: no completion, hover, definition or references", () => {
    expect(service.completions(source, source.indexOf("step = 1"))).toEqual([]);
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
    ).toEqual([0, 12]);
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

  it("offers and documents the keys the specification defines, only at a key", () => {
    const blank = source.indexOf("{ step = 1 }\n") + "{ step = 1 }\n".length;
    const keys = service.completions(source, blank);
    expect(keys.map((c) => [c.label, c.insertText, c.start, c.end])).toEqual([
      ['"osl/widget"', '"osl/widget" = ', blank, blank],
      ['"osl/multiline"', '"osl/multiline" = ', blank, blank],
      ['"osl/mask"', '"osl/mask" = ', blank, blank],
    ]);
    expect(keys[0]!.detail).toContain("a widget name, or an object");

    // What is typed of a key narrows the list and is replaced whole.
    const typed = source.replace('"ui/options"', '"osl/m"');
    const at = typed.indexOf('"osl/m"');
    expect(
      service
        .completions(typed, at + '"osl/m'.length)
        .map((c) => [c.label, c.start, c.end]),
    ).toEqual([
      ['"osl/multiline"', at, at + '"osl/m"'.length],
      ['"osl/mask"', at, at + '"osl/m"'.length],
    ]);
    // Not inside a nested object, a value or a comment.
    const nested = source.replace("{ step = 1 }", "{ step = 1,\n\n }");
    expect(
      service.completions(nested, nested.indexOf("step = 1,\n") + 10),
    ).toEqual([]);
    const commented = source.replace(
      '"ui/component"',
      '# "osl/w\n"ui/component"',
    );
    expect(
      service.completions(commented, commented.indexOf('# "osl/w') + 7),
    ).toEqual([]);

    const widget = source.replace('"ui/component"', '"osl/widget"');
    const hover = service.hover(widget, widget.indexOf("osl/widget") + 4);
    expect(hover?.markdown).toContain('**annotations["osl/widget"]**');
    expect(hover?.markdown).toContain("the verifier checks only the key");
    expect(widget.slice(hover!.start, hover!.end)).toBe('"osl/widget"');
    expect(service.hover(source, source.indexOf("ui/component") + 4)).toBe(
      undefined,
    );
  });

  it("reports an unknown key in the reserved osl/ namespace as an error at the key", async () => {
    const typo = source.replace('"ui/component"', '"osl/widgets"');
    const errors = (await service.diagnostics(typo)).diagnostics;
    expect(errors.map((d) => [d.severity, d.code])).toEqual([["error", "low"]]);
    expect(typo.slice(errors[0]!.start, errors[0]!.end)).toBe('"osl/widgets"');
    expect(errors[0]!.message).toContain(
      "the osl/ namespace is reserved for the keys the specification defines (osl/widget, osl/multiline, osl/mask)",
    );
    const defined = source.replace(
      '"ui/component" = "age"',
      '"osl/widget" = { name = "stepper", props = { step = 1 } }',
    );
    expect((await service.diagnostics(defined)).diagnostics).toEqual([]);
  });
});
