import { describe, expect, it } from "vitest";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "./index.ts";
const service = createLanguageService(parse);
describe("input initialization authoring", () => {
  it("offers shared fields and explains their dynamic types", async () => {
    const text =
      'scalar "Q" {\n scalar = "integer"\n prompt = "Value"\n default = 0\n disabled = Q.value == 0\n tags = ["unknown"]\n}';
    expect((await service.diagnostics(text)).diagnostics).toEqual([]);
    expect(
      service.hover(text, text.indexOf("default") + 2)?.markdown,
    ).toContain("this resource’s value type");
    expect(
      service.hover(text, text.indexOf("disabled") + 2)?.markdown,
    ).toContain("expression → boolean");
    const partial = 'scalar "Q" {\n \n}';
    const labels = service
      .completions(partial, partial.length - 2)
      .map((c) => c.label);
    for (const key of ["default", "disabled", "tags"])
      expect(labels).toContain(key);
  });
  it("localizes invalid defaults, disabled expressions and retired widgets", async () => {
    const text =
      'scalar "Q" {\n scalar = "integer"\n prompt = "Value"\n default = "bad"\n disabled = 1\n}';
    const diagnostics = (await service.diagnostics(text)).diagnostics;
    expect(diagnostics.map((d) => d.range.start.line)).toEqual([3, 4]);
    expect(diagnostics.every((d) => d.severity === "error")).toBe(true);
    const retired = text.replace(
      'default = "bad"\n disabled = 1',
      'input = {widget = "numeric"}',
    );
    expect(
      (await service.diagnostics(retired)).diagnostics.some((d) =>
        d.message.includes("tags"),
      ),
    ).toBe(true);
  });
});
