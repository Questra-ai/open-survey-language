import { expect, it } from "vitest";
import { expressionMemberIssues } from "./member-issues.ts";
import { inferExpressionType, type TypeEnvironment } from "./value-types.ts";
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
