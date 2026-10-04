import { describe, expect, it } from "vitest";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "./index.ts";
const service = createLanguageService(parse);
const source =
  'scalar "Q" {\n  page = Intro.id\n  scalar = "text"\n  prompt = "Intro"\n}\npage "Intro" {}\npage "Outro" { after = Intro.id }\n';
describe("page authoring", () => {
  it("offers only page targets and navigates typed references, excluding equal content strings", async () => {
    expect((await service.diagnostics(source)).diagnostics).toEqual([]);
    const offset = source.indexOf("Intro");
    expect(service.completions(source, offset).map((c) => c.label)).toEqual([
      "Intro.id",
      "Outro.id",
    ]);
    expect(service.hover(source, offset + 1)?.markdown).toContain(
      "page reference (membership)",
    );
    expect(service.definition(source, offset + 1)?.range.start).toEqual({
      line: 5,
      character: 6,
    });
    expect(
      service.references(source, offset + 1).map((r) => r.range.start.line),
    ).toEqual([5, 1, 6]);
    expect(
      service.definition(source, source.indexOf('"Intro"') + 2),
    ).toBeUndefined();
    expect(service.references(source, source.indexOf('"Intro"') + 2)).toEqual(
      [],
    );
    expect(
      service.hover(source, source.indexOf('"Intro"') + 2),
    ).toBeUndefined();
    expect(
      service.references(source, source.indexOf('page "Intro"') + 7).length,
    ).toBe(3);
    const incomplete = 'page "Intro" {}\npage "Outro" {\n after = \n}';
    expect(
      service
        .completions(incomplete, incomplete.length - 2)
        .map((c) => c.label),
    ).toContain("Intro.id");
  });
  it("does not navigate quoted, wrong-kind, or ambiguous targets", () => {
    for (const text of [
      source.replace("page = Intro.id", 'page = "Intro"'),
      source.replace('page "Intro"', 'compute "Intro"'),
      source + 'page "Intro" {}',
    ]) {
      expect(
        service.definition(text, text.indexOf("Intro") + 1),
      ).toBeUndefined();
    }
  });
  it("localizes unresolved references and cycles", async () => {
    const diagnostics = (
      await service.diagnostics(
        source.replace("page = Intro.id", "page = Missing.id"),
      )
    ).diagnostics;
    expect(diagnostics).toEqual([
      {
        range: {
          start: { line: 1, character: 9 },
          end: { line: 1, character: 19 },
        },
        severity: "error",
        source: "questra-verify",
        code: "low",
        message: 'reference target "Missing" is not declared',
        start: 22,
        end: 32,
      },
    ]);
    const cycles = (
      await service.diagnostics(
        'page "A" {after = B.id}\npage "B" {after = A.id}',
      )
    ).diagnostics;
    expect(cycles.length).toBe(2);
    expect(cycles.every((d) => d.message.includes("cycle"))).toBe(true);
    expect(cycles.map((d) => d.range.start.line)).toEqual([0, 1]);
  });
  it("offers page telemetry but no removed placement fields", () => {
    const text = 'oneOf "Q" {\n  ';
    const fields = service.completions(text, text.length).map((c) => c.label);
    expect(fields).toContain("page");
    for (const removed of ["section", "slot", "label", "minDwellSeconds"])
      expect(fields).not.toContain(removed);
    const expression =
      'page "Intro" {}\ncompute "C" {\n expression = Intro.\n}';
    expect(
      service
        .completions(expression, expression.length - 2)
        .map((c) => c.label),
    ).toEqual(["id", "telemetry"]);
  });
});

it("completes, hovers and navigates the identity member at both relationship and expression sites", async () => {
  await service.diagnostics(source);
  const identity = source.indexOf("Intro.id") + "Intro.".length;
  const completion = service
    .completions(source, identity)
    .find((c) => c.label === "id");
  expect(completion).toMatchObject({
    insertText: "id",
    start: identity,
    end: identity + 2,
  });
  expect(service.hover(source, identity + 1)?.markdown).toContain("Intro.id");
  expect(service.definition(source, identity + 1)?.range.start.line).toBe(5);
  expect(
    service.references(source, identity + 1).map((r) => r.range.start.line),
  ).toEqual([5, 1, 6]);
  const expression =
    source +
    'compute "Identity" {\n type = "string"\n expression = Intro.id\n}\n';
  expect((await service.diagnostics(expression)).diagnostics).toEqual([]);
  const offset = expression.lastIndexOf("Intro.id") + 6;
  expect(service.hover(expression, offset + 1)?.markdown).toContain("string");
  expect(service.definition(expression, offset + 1)?.range.start.line).toBe(5);
  expect(
    service.references(expression, offset + 1).map((r) => r.range.start.line),
  ).toEqual([5, 1, 6, 9]);
});
