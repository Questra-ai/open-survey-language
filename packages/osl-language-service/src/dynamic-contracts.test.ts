import { readFileSync } from "node:fs";
import { parse } from "@cdktf/hcl2json";
import { describe, expect, it } from "vitest";
import { createTextIndex } from "@questra-ai/osl-core/source";
import {
  completeOsl,
  hoverOsl,
  definitionOsl,
  parseOslDocument,
} from "./language-service.ts";
const source = `
radio "NumberChoice" {
 prompt = "Choose"
 choices = [{value=1,label="One"},{value=2,label="Two"}]
}
var "Numbers" {
 expression=[1,2]
}
forEach "Loop" {
 over=Numbers.value
 group "Group" {
  number "Inner" {
 prompt="Value"
 validation=[{expression=Inner.value > 0}]
 }
 }
 var "Local" {
 type="number"
 expression=Loop.item
 }
}
var "Result" {
 type="number"
 expression=NumberChoice.value
}
text "Future" {
 prompt="Later"
}
`;
const at = (text: string, needle: string, delta = needle.length) =>
  createTextIndex(text).positionAt(text.indexOf(needle) + delta);
describe("shared editor dynamic contracts", () => {
  it("shows resource-derived output types in member completion and hover", async () => {
    const doc = await parseOslDocument(source, {}, parse);
    expect(doc.diagnostics).toEqual([]);
    const position = at(source, "expression=NumberChoice.");
    expect(
      completeOsl(doc, position).find((item) => item.label === "value")?.detail,
    ).toContain("integer | null");
    expect(
      hoverOsl(doc, at(source, "expression=NumberChoice.value"))?.contents
        .value,
    ).toContain("integer | null");
    expect(hoverOsl(doc, at(source, "choices", 3))?.contents.value).toContain(
      "expression → Array<",
    );
  });
  it("shares forward globals, the loop handle, group names and self-answer scope", async () => {
    const doc = await parseOslDocument(source, {}, parse);
    const inside = completeOsl(doc, at(source, "expression=Loop.item", 11));
    expect(inside.some((item) => item.label === "Loop")).toBe(true);
    expect(inside.some((item) => item.label === "Inner")).toBe(true);
    expect(inside.some((item) => item.label === "Future")).toBe(true);
    const current = completeOsl(doc, at(source, "expression=Loop.", 16));
    expect(current.map((item) => [item.label, item.detail])).toEqual([
      ["item", expect.stringContaining("integer")],
      ["index", expect.stringContaining("integer")],
    ]);
    const outside = completeOsl(
      doc,
      at(source, "expression=NumberChoice.value"),
    );
    expect(outside.some((item) => item.label === "Inner")).toBe(false);
    const self = definitionOsl(doc, at(source, "expression=Inner", 14));
    expect(self?.range).toBeDefined();
  });
  it("keeps lexical completion for incomplete expressions without inventing result types", async () => {
    const incomplete = source.replace("expression=Loop.item", "expression=Lo");
    const doc = await parseOslDocument(incomplete, {}, parse);
    expect(
      completeOsl(doc, at(incomplete, "expression=Lo")).some(
        (item) => item.label === "Loop",
      ),
    ).toBe(true);
    const broken = source.replace("expression=Loop.item", "expression=Loop.");
    const brokenDoc = await parseOslDocument(broken, {}, parse);
    expect(
      completeOsl(brokenDoc, at(broken, "expression=Loop.")).map(
        (item) => item.label,
      ),
    ).toEqual(["item", "index"]);
  });
  it("completes a pass read by index from its item, index and body elements", async () => {
    const text =
      source +
      'var "First" {\n expression = length(Loop) > 0 ? Loop[0].Inner.value : null\n}\n';
    const doc = await parseOslDocument(text, {}, parse);
    expect(doc.diagnostics).toEqual([]);
    expect(
      completeOsl(doc, at(text, "Loop[0].")).map((item) => item.label),
    ).toEqual(["item", "index", "Group", "Inner", "Local"]);
    expect(
      completeOsl(doc, at(text, "Loop[0].Inner.")).map((item) => item.label),
    ).toEqual([
      "value",
      "optOut",
      "prompt",
      "answered",
      "presented",
      "elapsedSeconds",
    ]);
    expect(hoverOsl(doc, at(text, "Loop[0].Inner.v", 15))?.contents.value).toBe(
      "**Loop[0].Inner.value** → number | null",
    );
    const outside = completeOsl(doc, at(text, "Loop[0]", 4));
    expect(outside.some((item) => item.label === "item")).toBe(false);
  });
  it("publishes a precise produced/expected mismatch from core", async () => {
    const bad = source.replace(
      'type="number"\n expression=NumberChoice.value',
      'type="boolean"\n expression=NumberChoice.value',
    );
    const doc = await parseOslDocument(bad, {}, parse);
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
  const text = readFileSync("fixtures/structured-var.osl", "utf8");
  const doc = await parseOslDocument(text, {}, parse);
  expect(doc.diagnostics).toEqual([]);
  expect(
    completeOsl(doc, at(text, "expression = eachPoint.item.position.")).map(
      (item) => item.label,
    ),
  ).toEqual(expect.arrayContaining(["x", "y"]));
  expect(
    hoverOsl(doc, at(text, "expression = eachPoint.item.position.x"))?.contents
      .value,
  ).toContain("integer");
  const bad = text.replace('type = "number"', 'type = "boolean"');
  expect(
    (await parseOslDocument(bad, {}, parse)).diagnostics.some((d) =>
      d.message.includes("expression produces"),
    ),
  ).toBe(true);
});
