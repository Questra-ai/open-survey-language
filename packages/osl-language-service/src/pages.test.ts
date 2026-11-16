import { describe, expect, it } from "vitest";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "./index.ts";
const service = createLanguageService(parse);
const source =
  'scalar "Q" {\n  page = Intro.id\n  scalar = "text"\n  prompt = "Intro"\n}\npage "Intro" {}\npage "Outro" {}\n';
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
    ).toEqual([5, 1]);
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
    ).toBe(2);
    const incomplete = 'page "Intro" {}\nscalar "Q" {\n page = \n}';
    expect(
      service
        .completions(incomplete, incomplete.length - 2)
        .map((c) => c.label),
    ).toContain("Intro.id");
  });
  it("offers no `after` in a page and reports one at its key, with what to do instead", async () => {
    const inPage = 'page "Intro" {\n  ';
    expect(
      service.completions(inPage, inPage.length).map((c) => c.label),
    ).not.toContain("after");
    const text = 'page "Intro" {}\npage "Outro" {\n  after = Intro.id\n}\n';
    const reported = (await service.diagnostics(text)).diagnostics.find((d) =>
      d.message.includes("`after` is not a page attribute"),
    );
    expect(reported).toMatchObject({
      range: {
        start: { line: 2, character: 2 },
        end: { line: 2, character: 7 },
      },
      severity: "error",
      message:
        "HCL compile error: survey.osl:3,3-8: `after` is not a page attribute; pages are ordered by where they are declared — remove `after` and move this page declaration to where the page belongs in the survey",
    });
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
  it("localizes unresolved references", async () => {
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
        source: "osl-verify",
        code: "low",
        message: 'reference target "Missing" is not declared',
        start: 22,
        end: 32,
      },
    ]);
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
  ).toEqual([5, 1]);
  const expression =
    source +
    'compute "Identity" {\n type = "string"\n expression = Intro.id\n}\n';
  expect((await service.diagnostics(expression)).diagnostics).toEqual([]);
  const offset = expression.lastIndexOf("Intro.id") + 6;
  expect(service.hover(expression, offset + 1)?.markdown).toContain("string");
  expect(service.definition(expression, offset + 1)?.range.start.line).toBe(5);
  expect(
    service.references(expression, offset + 1).map((r) => r.range.start.line),
  ).toEqual([5, 1, 9]);
});
