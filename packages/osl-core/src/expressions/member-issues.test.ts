import { expect, it } from "vitest";
import { expressionMemberIssues } from "./member-issues.ts";
import {
  inferExpressionType,
  type TypeEnvironment,
  type ValueType,
} from "./value-types.ts";
const item = {
  type: "object" as const,
  fields: {
    otherText: {
      type: "union" as const,
      options: ["string" as const, "null" as const],
    },
  },
};
const env: TypeEnvironment = {
  resolve: (_name, member) =>
    member === "selected" ? { type: "array", items: item } : "any",
  call: () => "any",
};
it("reports a field of text, a number or true or false, and defers what may have it", () => {
  const values: Record<string, ValueType> = {
    text: { type: "union", options: ["string", "null"] },
    count: "integer",
    flag: "boolean",
    code: { type: "union", options: ["string", "number", "integer"] },
    textOrItem: { type: "union", options: ["string", item] },
    nothing: "null",
    unknown: "any",
    texts: { type: "array", items: "string" },
  };
  const plain: TypeEnvironment = {
    resolve: (name) => values[name] ?? "any",
    call: () => "any",
  };
  const reads = (source: string) =>
    expressionMemberIssues(source, plain).map((i) => [i.member, i.plain]);
  expect(reads("text.value.year")).toEqual([["year", "text"]]);
  expect(reads('text.value["year"]')).toEqual([["year", "text"]]);
  expect(reads("count.value.length")).toEqual([["length", "a number"]]);
  expect(reads("flag.value.label")).toEqual([["label", "true or false"]]);
  expect(reads("code.value.label")).toEqual([["label", "text, or a number"]]);
  expect(reads("[for t in texts.value : t.label]")).toEqual([
    ["label", "text"],
  ]);
  expect(reads('"On ${text.value.year}"')).toEqual([["year", "text"]]);
  // Neither the text nor the record has it.
  expect(reads("textOrItem.value.missing")).toEqual([["missing", undefined]]);
  for (const source of [
    "text.value.length",
    "text.value[0]",
    "text.value[*]",
    "textOrItem.value.otherText",
    "nothing.value.year",
    "unknown.value.year",
    "texts.value.length",
  ])
    expect(reads(source), source).toEqual([]);
});
it("validates known indexed, splatted and lexically bound fields without rejecting unknown data", () => {
  for (const source of [
    "Q.selected[0].missing == null",
    "Q.selected[*].missing",
    "[for c in Q.selected : c.missing]",
    "Q.selected.map(c => c.missing)",
    'Q.selected[0]["missing"]',
  ])
    expect(expressionMemberIssues(source, env)).toEqual([
      { member: "missing", tables: [] },
    ]);
  for (const source of [
    "Q.selected[0].otherText",
    "Q.selected[*].otherText",
    "[for c in Q.selected : c.otherText]",
    "Q.selected.map(c => c.otherText)",
    "Unknown.value.whatever",
  ])
    expect(expressionMemberIssues(source, env)).toEqual([]);
  expect(inferExpressionType("Q.selected[*].otherText", env)).toEqual({
    type: "array",
    items: item.fields.otherText,
  });
  expect(expressionMemberIssues("Q.selected[0].__proto__", env)).toEqual([
    { member: "__proto__", tables: [] },
  ]);
});
it("reports a field read from a list, and how its entries are read", () => {
  const row: ValueType = { type: "object", fields: { code: "integer" } };
  const rows: ValueType = { type: "array", items: row };
  const values: Record<string, ValueType> = {
    nested: { type: "array", items: rows },
    flat: { type: "union", options: [rows, "null"] },
    rowOrRows: { type: "union", options: [row, rows] },
    unknown: "any",
    unknowns: { type: "array", items: "any" },
  };
  const lists: TypeEnvironment = {
    resolve: (name) => values[name] ?? "any",
    call: () => "any",
  };
  const reads = (source: string) =>
    expressionMemberIssues(source, lists).map((i) => [
      i.member,
      i.list?.written,
      i.list?.entries,
    ]);
  for (const [source, written, entries] of [
    ["[for d in nested.value : d.code]", "d", true],
    ["nested.value[0].code", "nested.value[0]", true],
    ["nested.value[*].code", undefined, true],
    ['"Code ${flat.value.code}"', "flat.value", true],
    ["unknowns.value.code", "unknowns.value", true],
    // The entries are lists themselves.
    ["nested.value.code", "nested.value", false],
  ] as const)
    expect(reads(source), source).toEqual([["code", written, entries]]);
  for (const source of [
    "[for d in flat.value : d.code]",
    "[for d in nested.value : [for e in d : e.code]]",
    "[for d in nested.value : d[0].code]",
    "nested.value[*][0].code",
    'flat.value["0"].code',
    "nested.value[0].length",
    "nested.value.map(d => d[0].code)",
    "flat.value.slice(0, 1)",
    "rowOrRows.value.code",
    "unknown.value.code",
    "[for d in unknown.value : d.code]",
  ])
    expect(reads(source), source).toEqual([]);
});
