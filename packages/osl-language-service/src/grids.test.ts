import { describe, expect, it } from "vitest";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "./index.ts";
const service = createLanguageService(parse);

const fieldsOf = (kind: string) => {
  const text = `${kind} "Q" {\n \n}`;
  return service.completions(text, text.length - 2).map((c) => c.label);
};

describe("grid authoring", () => {
  it("offers each grid exactly the settings that apply to it", () => {
    const settings = [
      "columnMin",
      "columnMax",
      "min",
      "max",
      "integer",
      "rowSum",
      "columnSum",
      "prefix",
      "suffix",
      "minLength",
      "maxLength",
      "format",
      "pattern",
      "optOut",
    ];
    const offered = Object.fromEntries(
      ["radioGrid", "checkboxGrid", "numberGrid", "textGrid"].map((kind) => [
        kind,
        settings.filter((f) => fieldsOf(kind).includes(f)),
      ]),
    );
    expect(offered).toEqual({
      radioGrid: ["columnMin", "columnMax"],
      checkboxGrid: ["columnMin", "columnMax", "min", "max"],
      numberGrid: [
        "min",
        "max",
        "integer",
        "rowSum",
        "columnSum",
        "prefix",
        "suffix",
        "optOut",
      ],
      textGrid: ["minLength", "maxLength", "format", "pattern", "optOut"],
    });
    for (const kind of [
      "radioGrid",
      "checkboxGrid",
      "numberGrid",
      "textGrid",
    ]) {
      for (const shared of [
        "rows",
        "columns",
        "rowOrder",
        "columnOrder",
        "messages",
        "validation",
        "default",
        "disabled",
        "autoSet",
        "optional",
      ])
        expect(fieldsOf(kind), `${kind}.${shared}`).toContain(shared);
      for (const absent of ["input", "noAnswer", "placeholder", "cols"])
        expect(fieldsOf(kind), `${kind}.${absent}`).not.toContain(absent);
    }
  });

  it("reports a setting on the wrong grid as an unknown attribute", async () => {
    const text =
      'radioGrid "a" {\n  optOut = []\n  prompt = "A"\n  rows = [{ value = 1, label = "R" }]\n  columns = [{ value = 1, label = "X" }, { value = 2, label = "Y" }]\n}\ntextGrid "b" {\n  rowSum = 1\n  prompt = "B"\n  rows = [{ value = 1, label = "R" }]\n}\n';
    expect((await service.diagnostics(text)).diagnostics).toEqual([
      {
        range: {
          start: { line: 1, character: 2 },
          end: { line: 1, character: 8 },
        },
        severity: "error",
        source: "osl-hcl",
        code: "unknown-attribute",
        message: 'Unknown attribute "optOut" on radioGrid "a".',
        start: 18,
        end: 24,
      },
      {
        range: {
          start: { line: 7, character: 2 },
          end: { line: 7, character: 8 },
        },
        severity: "error",
        source: "osl-hcl",
        code: "unknown-attribute",
        message: 'Unknown attribute "rowSum" on textGrid "b".',
        start: 171,
        end: 177,
      },
    ]);
  });
});
