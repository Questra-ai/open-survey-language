import { readFileSync } from "node:fs";
import { parse } from "@cdktf/hcl2json";
import { describe, expect, it } from "vitest";
import { createTextIndex } from "@qsl/core/source";
import {
  completeQuestra,
  hoverQuestra,
  definitionQuestra,
  parseQuestraDocument,
} from "./language-service.ts";
const source = `
oneOf "NumberChoice" {
 prompt = "Choose"
 choices = [{value=1,label="One"},{value=2,label="Two"}]
}
compute "Numbers" {
 type="array"
 items="number"
 expression=[1,2]
}
forEach "Loop" {
 over=Numbers.value
 as="item"
 group "Group" {
  scalar "Inner" {
 scalar="number"
 prompt="Value"
 validation=[{kind="min",value=Inner.value}]
 }
 }
 compute "Local" {
 type="number"
 expression=item
 }
}
compute "Result" {
 type="number"
 expression=NumberChoice.value
}
scalar "Future" {
 scalar="boolean"
 prompt="Later"
}
`;
const at = (text: string, needle: string, delta = needle.length) =>
  createTextIndex(text).positionAt(text.indexOf(needle) + delta);
describe("shared editor dynamic contracts", () => {
  it("shows resource-derived output types in member completion and hover", async () => {
    const doc = await parseQuestraDocument(source, {}, parse);
    expect(doc.diagnostics).toEqual([]);
    const position = at(source, "expression=NumberChoice.");
    expect(
      completeQuestra(doc, position).find((item) => item.label === "value")
        ?.detail,
    ).toContain("integer | null");
    expect(
      hoverQuestra(doc, at(source, "expression=NumberChoice.value"))?.contents
        .value,
    ).toContain("integer | null");
    expect(
      hoverQuestra(doc, at(source, "choices", 3))?.contents.value,
    ).toContain("expression → Array<");
  });
  it("shares forward globals, lexical loop iterators, group names and self-answer scope", async () => {
    const doc = await parseQuestraDocument(source, {}, parse);
    const inside = completeQuestra(doc, at(source, "expression=item"));
    expect(inside.some((item) => item.label === "item")).toBe(true);
    expect(inside.some((item) => item.label === "Inner")).toBe(true);
    expect(inside.some((item) => item.label === "Future")).toBe(true);
    const outside = completeQuestra(
      doc,
      at(source, "expression=NumberChoice.value"),
    );
    expect(
      outside.some((item) => item.label === "item" || item.label === "Inner"),
    ).toBe(false);
    const self = definitionQuestra(doc, at(source, "value=Inner", 9));
    expect(self?.range).toBeDefined();
  });
  it("keeps lexical completion for incomplete expressions without inventing result types", async () => {
    const incomplete = source.replace("expression=item", "expression=it");
    const doc = await parseQuestraDocument(incomplete, {}, parse);
    expect(
      completeQuestra(doc, at(incomplete, "expression=it")).some(
        (item) => item.label === "item",
      ),
    ).toBe(true);
    const broken = source.replace("expression=item", "expression=item.");
    const brokenDoc = await parseQuestraDocument(broken, {}, parse);
    expect(
      completeQuestra(brokenDoc, at(broken, "expression=item", 11)).some(
        (item) => item.label === "item",
      ),
    ).toBe(true);
  });
  it("publishes a precise produced/expected mismatch from core", async () => {
    const bad = source.replace(
      'type="number"\n expression=NumberChoice.value',
      'type="boolean"\n expression=NumberChoice.value',
    );
    const doc = await parseQuestraDocument(bad, {}, parse);
    const issue = doc.diagnostics.find((d) =>
      d.message.includes("expression produces"),
    );
    expect(issue?.severity).toBe("error");
    expect(issue?.range.start).toEqual(
      at(bad, "expression=NumberChoice.value", 11),
    );
  });
});

it("uses generic nested non-choice outputs in the editor and rejects incompatible consumers", async () => {
  const text = readFileSync("examples/points-contract.qsl", "utf8");
  const doc = await parseQuestraDocument(text, {}, parse);
  expect(doc.diagnostics).toEqual([]);
  expect(
    completeQuestra(doc, at(text, "expression = point.position.")).map(
      (item) => item.label,
    ),
  ).toEqual(expect.arrayContaining(["x", "y"]));
  expect(
    hoverQuestra(doc, at(text, "expression = point.position.x"))?.contents
      .value,
  ).toContain("integer");
  const bad = text.replace('type = "number"', 'type = "boolean"');
  expect(
    (await parseQuestraDocument(bad, {}, parse)).diagnostics.some((d) =>
      d.message.includes("expression produces"),
    ),
  ).toBe(true);
});
