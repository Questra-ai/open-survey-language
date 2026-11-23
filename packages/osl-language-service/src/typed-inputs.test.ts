import { describe, expect, it } from "vitest";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "./index.ts";
const service = createLanguageService(parse);

const fieldsOf = (kind: string) => {
  const text = `${kind} "Q" {\n \n}`;
  return service.completions(text, text.length - 2).map((c) => c.label);
};

describe("typed input authoring", () => {
  it("offers each element exactly the limits that apply to it", () => {
    const limits = [
      "format",
      "pattern",
      "minLength",
      "maxLength",
      "min",
      "max",
      "minEntries",
      "maxEntries",
      "integer",
      "precision",
    ];
    const offered = Object.fromEntries(
      ["text", "number", "date", "time", "textList", "numberList"].map(
        (kind) => [kind, limits.filter((f) => fieldsOf(kind).includes(f))],
      ),
    );
    expect(offered).toEqual({
      text: ["format", "pattern", "minLength", "maxLength"],
      number: ["min", "max", "integer"],
      date: ["min", "max", "precision"],
      time: ["min", "max", "precision"],
      textList: [
        "format",
        "pattern",
        "minLength",
        "maxLength",
        "minEntries",
        "maxEntries",
      ],
      numberList: ["min", "max", "minEntries", "maxEntries", "integer"],
    });
    for (const kind of ["text", "number", "date", "time"])
      for (const shared of [
        "placeholder",
        "optOut",
        "messages",
        "validation",
        "default",
        "disabled",
        "autoSet",
        "optional",
      ])
        expect(fieldsOf(kind), `${kind}.${shared}`).toContain(shared);
    for (const kind of ["text", "number", "date", "time"])
      for (const absent of ["choices", "order", "rows"])
        expect(fieldsOf(kind), `${kind}.${absent}`).not.toContain(absent);
  });

  it("offers messages on every choice question", () => {
    for (const kind of ["radio", "checkbox", "rank"])
      expect(fieldsOf(kind), `${kind}.messages`).toContain("messages");
  });

  it("reports a limit on the wrong element as an unknown attribute", async () => {
    const text =
      'number "age" {\n  prompt = "Age?"\n  maxLength = 3\n}\ntext "city" {\n  prompt = "City?"\n  integer = true\n}\n';
    expect((await service.diagnostics(text)).diagnostics).toEqual([
      {
        range: {
          start: { line: 2, character: 2 },
          end: { line: 2, character: 11 },
        },
        severity: "error",
        source: "osl-hcl",
        code: "unknown-attribute",
        message: 'Unknown attribute "maxLength" on number "age".',
        start: 35,
        end: 44,
      },
      {
        range: {
          start: { line: 6, character: 2 },
          end: { line: 6, character: 9 },
        },
        severity: "error",
        source: "osl-hcl",
        code: "unknown-attribute",
        message: 'Unknown attribute "integer" on text "city".',
        start: 86,
        end: 93,
      },
    ]);
  });

  it("locates a pattern outside the portable subset and documents the subset", async () => {
    const text =
      'text "code" {\n  prompt  = "Code?"\n  pattern = "[0-9]+(?=x)"\n}\n';
    expect((await service.diagnostics(text)).diagnostics).toEqual([
      {
        range: {
          start: { line: 2, character: 12 },
          end: { line: 2, character: 25 },
        },
        severity: "error",
        source: "osl-verify",
        code: "low",
        message:
          "pattern uses a lookahead at position 7, which is outside the portable pattern subset",
        start: 46,
        end: 59,
      },
    ]);
    expect(
      service.hover(text, text.indexOf("pattern") + 2)?.markdown,
    ).toContain("Shorthand classes such as `\\d`");
  });

  it("types the opt-out output from the declared opt-outs", async () => {
    const text =
      'number "age" {\n  prompt = "Age?"\n  optOut = [{ value = "refused", label = "Prefer not to say" }]\n}\nvar "probe" {\n  type = "text"\n  expression = age.optOut\n}\n';
    expect((await service.diagnostics(text)).diagnostics).toEqual([]);
    const offset = text.indexOf("age.optOut") + 4;
    expect(
      service.completions(text, offset).find((c) => c.label === "optOut")
        ?.detail,
    ).toContain("string | null");
  });

  it("reports a pipe in a placeholder at the pipe, and leaves a piped prompt alone", async () => {
    const text =
      'text "city" {\n  prompt = "Which city?"\n}\ntext "street" {\n  prompt = "Which street in ${city.value}?"\n  placeholder = "A street in ${city.value}"\n}\n';
    const result = await service.diagnostics(text);
    expect(
      result.diagnostics.map((d) => [
        d.severity,
        d.code,
        text.slice(d.start, d.end),
      ]),
    ).toEqual([["error", "parse", "${"]]);
    expect(result.diagnostics[0]!.range.start).toEqual({
      line: 5,
      character: 29,
    });
    expect(result.diagnostics[0]!.message).toContain(
      "placeholder is plain text, shown as written",
    );

    const valid = text.replace(' in ${city.value}"\n}\n', '"\n}\n');
    expect((await service.diagnostics(valid)).diagnostics).toEqual([]);
  });

  it("reports a pipe in a pattern at the pipe, and accepts an anchored pattern", async () => {
    const text =
      'text "city" {\n  prompt = "Which city?"\n}\ntext "zip" {\n  prompt = "Postcode?"\n  pattern = "[0-9]{5}${city.value}"\n}\n';
    const result = await service.diagnostics(text);
    expect(
      result.diagnostics.map((d) => [
        d.severity,
        d.code,
        text.slice(d.start, d.end),
      ]),
    ).toEqual([["error", "parse", "${"]]);
    expect(result.diagnostics[0]!.message).toContain(
      "pattern is a regular expression, fixed when the survey is written",
    );

    const valid = text.replace("${city.value}", "$");
    expect((await service.diagnostics(valid)).diagnostics).toEqual([]);
  });
});
