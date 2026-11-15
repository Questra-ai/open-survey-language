import { describe, expect, it } from "vitest";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "./index.ts";
import {
  compileHcl,
  ProgramSchema,
  serializeProgramToHcl,
} from "@questra-ai/osl-core/portable";
const service = createLanguageService(parse);
const source =
  'page "Intro" {}\ncompute "Elapsed" {\n  type = "number"\n  expression = Intro.telemetry.elapsedSeconds\n}\n';

describe("page telemetry authoring", () => {
  it("infers nullable numbers and roundtrips implicit output references", async () => {
    expect((await service.diagnostics(source)).diagnostics).toEqual([]);
    expect(service.hover(source, 87)?.markdown).toContain("number | null");
    expect(service.completions(source, 85).map((c) => c.label)).toEqual([
      "elapsedSeconds",
    ]);
    expect(service.completions(source, 69).map((c) => c.label)).toContain(
      "Intro",
    );
    const p = ProgramSchema.parse((await compileHcl(source, parse)).program);
    expect(
      ProgramSchema.parse(
        (await compileHcl(serializeProgramToHcl(p), parse)).program,
      ),
    ).toEqual(p);
  });
  it.each([
    ["Missing.telemetry.elapsedSeconds", "undeclared"],
    ["Intro.value", "does not expose"],
    ['Intro.telemetry["missing"]', "does not expose"],
    ['Intro["telemetry"]["missing"]', "does not expose"],
    ["Intro.telemetry.missing", "does not expose"],
    ["Intro.telemetry.elapsedSeconds.foo", "does not expose"],
  ])("rejects invalid reference %s", async (expression, message) => {
    const diagnostics = (
      await service.diagnostics(
        source.replace("Intro.telemetry.elapsedSeconds", expression),
      )
    ).diagnostics;
    expect(
      diagnostics.some(
        (d) => d.severity === "error" && d.message.includes(message),
      ),
    ).toBe(true);
  });
  it("rejects authored telemetry and incompatible receiving types", async () => {
    expect(
      (
        await service.diagnostics(
          source.replace(
            'page "Intro" {}',
            'page "Intro" { telemetry = { elapsedSeconds = 0 } }',
          ),
        )
      ).diagnostics.length,
    ).toBeGreaterThan(0);
    expect(
      (
        await service.diagnostics(
          source.replace('type = "number"', 'type = "boolean"'),
        )
      ).diagnostics.length,
    ).toBeGreaterThan(0);
  });
  it("navigates page expressions and memberships, excluding equal prose/comments", async () => {
    const text =
      source +
      'scalar "Q" {\n page = Intro.id\n scalar = "text"\n prompt = "Intro.telemetry.elapsedSeconds"\n when = Intro.telemetry.elapsedSeconds >= 1\n}\n# Intro.telemetry.elapsedSeconds\n';
    await service.diagnostics(text);
    expect(service.definition(text, 71)?.range.start).toEqual({
      line: 0,
      character: 6,
    });
    expect(service.references(text, 71).map((r) => r.range.start.line)).toEqual(
      [0, 6, 3, 9],
    );
    expect(
      service.definition(text, text.indexOf('"Intro.telemetry') + 2),
    ).toBeUndefined();
    expect(service.references(text, text.indexOf("# Intro") + 3)).toEqual([]);
  });
  it("supports page time in existing when, terminate and goto expressions", async () => {
    const text =
      'page "Intro" {}\nscalar "Q" {\n page = Intro.id\n scalar = "text"\n prompt = "Reflect"\n when = Intro.telemetry.elapsedSeconds >= 1\n}\nterminate "Stop" {\n when = Intro.telemetry.elapsedSeconds > 60\n code = "timeout"\n}\ngoto "Jump" {\n when = Intro.telemetry.elapsedSeconds >= 5\n target = "Q"\n}\n';
    expect((await service.diagnostics(text)).diagnostics).toEqual([]);
  });
});
