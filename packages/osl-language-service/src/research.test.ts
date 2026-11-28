import { describe, expect, it } from "vitest";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "./index.ts";
const service = createLanguageService(parse);

const fieldsOf = (kind: string) => {
  const text = `${kind} "Q" {\n \n}`;
  return service
    .completions(text, text.length - 2)
    .map((c) => c.label)
    .sort();
};

describe("research element authoring", () => {
  it("offers each research element exactly its fields", () => {
    const element = ["annotations", "when"];
    const question = ["prompt", "instructions", "validation", "messages"];
    expect(fieldsOf("pick")).toEqual([
      "annotations",
      "balanceOn",
      "count",
      "from",
      "method",
      "target",
      "when",
    ]);
    expect(fieldsOf("maxdiff")).toEqual(
      [
        ...element,
        ...question,
        "set",
        "items",
        "mostLabel",
        "leastLabel",
      ].sort(),
    );
    expect(fieldsOf("conjoint")).toEqual(
      [...element, ...question, "profiles", "attributes", "noneLabel"].sort(),
    );
    expect(fieldsOf("textHighlight")).toEqual(
      [
        ...element,
        ...question,
        "optional",
        "text",
        "markers",
        "min",
        "max",
      ].sort(),
    );
    expect(fieldsOf("recording")).toEqual(
      [
        ...element,
        ...question,
        "optional",
        "optOut",
        "audioOnly",
        "minSeconds",
        "maxSeconds",
      ].sort(),
    );
  });

  it("accepts on messages only the failures the element can have", async () => {
    const messages = async (kind: string, body: string, key: string) =>
      (
        await service.diagnostics(
          `${kind} "Q" {\n  prompt = "P"\n${body}  messages = { ${key} = "Say so." }\n}\n`,
        )
      ).diagnostics.map((d) => d.message);
    const maxdiff =
      '  set = []\n  items = [{ value = 1, label = "A" }]\n  mostLabel = "M"\n  leastLabel = "L"\n';
    const conjoint =
      '  profiles = []\n  attributes = [{ name = "a", label = "A", levels = [{ value = 1, label = "One" }] }]\n';
    const highlight =
      '  text = "[a](#a) [b](#b)"\n  markers = [{ value = 1, label = "Pen" }]\n';
    expect(await messages("maxdiff", maxdiff, "required")).toEqual([]);
    expect(await messages("maxdiff", maxdiff, "range")).toEqual([
      'Unrecognized key: "range"',
    ]);
    expect(await messages("conjoint", conjoint, "required")).toEqual([]);
    expect(await messages("conjoint", conjoint, "range")).toEqual([
      'Unrecognized key: "range"',
    ]);
    expect(await messages("textHighlight", highlight, "range")).toEqual([]);
    expect(await messages("textHighlight", highlight, "length")).toEqual([
      'Unrecognized key: "length"',
    ]);
    expect(await messages("recording", "", "range")).toEqual([]);
    expect(await messages("recording", "", "format")).toEqual([
      'Unrecognized key: "format"',
    ]);
  });

  it("reports a field the element does not have as an unknown attribute", async () => {
    const text =
      'maxdiff "m" {\n  prompt = "P"\n  set = []\n  items = [{ value = 1, label = "A" }]\n  mostLabel = "M"\n  leastLabel = "L"\n  optional = true\n}\nrecording "r" {\n  prompt = "Say"\n  default = "x"\n}\n';
    expect((await service.diagnostics(text)).diagnostics).toEqual([
      {
        range: {
          start: { line: 6, character: 2 },
          end: { line: 6, character: 10 },
        },
        severity: "error",
        source: "osl-hcl",
        code: "unknown-attribute",
        message: 'Unknown attribute "optional" on maxdiff "m".',
        start: 118,
        end: 126,
      },
      {
        range: {
          start: { line: 10, character: 2 },
          end: { line: 10, character: 9 },
        },
        severity: "error",
        source: "osl-hcl",
        code: "unknown-attribute",
        message: 'Unknown attribute "default" on recording "r".',
        start: 171,
        end: 178,
      },
    ]);
  });

  it("locates a unit problem in a highlight passage", async () => {
    const text =
      'textHighlight "Q" {\n  prompt  = "Mark"\n  text    = "Only [one](#one) unit"\n  markers = [{ value = 1, label = "Pen" }]\n}\n';
    expect((await service.diagnostics(text)).diagnostics).toEqual([
      {
        range: {
          start: { line: 2, character: 12 },
          end: { line: 2, character: 35 },
        },
        severity: "error",
        source: "osl-verify",
        code: "low",
        message:
          'textHighlight "Q" has one unit; write at least two, each as a link [phrase](#key)',
        start: 51,
        end: 74,
      },
    ]);
  });
});

it("completes fields inside a named pick target and locates its invalid size", async () => {
  const text =
    'pick "p" {\n  from = [1]\n  target "fruit" {\n    values = [1]\n    \n  }\n}';
  expect(
    service.completions(text, text.indexOf("    \n") + 4).map((c) => c.label),
  ).toEqual(["n"]);
  const invalid = text.replace("    \n", "    n = 0\n");
  const { diagnostics } = await service.diagnostics(invalid);
  expect(diagnostics).toContainEqual(
    expect.objectContaining({
      severity: "error",
      range: {
        start: { line: 4, character: 8 },
        end: { line: 4, character: 9 },
      },
    }),
  );
});
