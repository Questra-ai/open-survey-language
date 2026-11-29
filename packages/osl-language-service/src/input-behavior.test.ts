import { describe, expect, it } from "vitest";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "./index.ts";
const service = createLanguageService(parse);
describe("input initialization authoring", () => {
  it("offers shared fields and explains their dynamic types", async () => {
    const text =
      'number "Q" {\n integer = true\n prompt = "Value"\n default = 0\n disabled = Q.value == 0\n}';
    expect((await service.diagnostics(text)).diagnostics).toEqual([]);
    expect(
      service.hover(text, text.indexOf("default") + 2)?.markdown,
    ).toContain("this resource’s value type");
    expect(
      service.hover(text, text.indexOf("disabled") + 2)?.markdown,
    ).toContain("expression → boolean");
    const partial = 'number "Q" {\n \n}';
    const labels = service
      .completions(partial, partial.length - 2)
      .map((c) => c.label);
    for (const key of ["default", "disabled"]) expect(labels).toContain(key);
  });
  it("localizes invalid defaults and disabled expressions", async () => {
    const text =
      'number "Q" {\n integer = true\n prompt = "Value"\n default = "bad"\n disabled = 1\n}';
    const diagnostics = (await service.diagnostics(text)).diagnostics;
    expect(diagnostics.map((d) => d.range.start.line)).toEqual([3, 4]);
    expect(diagnostics.every((d) => d.severity === "error")).toBe(true);
  });
});

it("locates an automatic answer excluded by the question's count gate", async () => {
  const count = "length([for n in Ages.value : n if n >= 8])";
  const source = (gate: string, auto: string) => `numberList "Ages" {
  prompt = "Ages?"
  maxEntries = 3
}
number "Age" {
  prompt = "Which age?"
  when = ${gate}
  autoSet = { when = ${auto}, value = 8 }
}`;
  for (const [gate, auto, conflicts] of [
    [
      `${count} > 1`,
      "1 == length([for age in Ages.value : age if age >= 8])",
      true,
    ],
    [`Ages.answered && ${count} < 2`, `${count} > 1`, true],
    [`${count} >= 1`, `${count} == 1`, false],
    [`${count} > 1 || Ages.answered`, `${count} == 1`, false],
    [`${count} > 1`, "length([for n in Ages.value : n if n >= 9]) == 1", false],
  ] as const) {
    const { diagnostics } = await service.diagnostics(source(gate, auto));
    expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    const results = diagnostics.filter(
      (d) => d.code === "unreachable-auto-set",
    );
    expect(results).toHaveLength(conflicts ? 1 : 0);
    if (conflicts)
      expect(results[0]).toMatchObject({
        severity: "warning",
        range: { start: { line: 7 } },
      });
  }
});
