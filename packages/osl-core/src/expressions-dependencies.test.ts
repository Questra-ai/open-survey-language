import { describe, expect, it } from "vitest";
import {
  collectExpressionDependencies,
  referencedRootIdentifiers,
} from "./expressions.ts";

function roots(expression: string): string[] {
  return [...referencedRootIdentifiers(expression)].sort();
}

function deps(expression: string, known: string[]): string[] {
  return [...collectExpressionDependencies(expression, known)].sort();
}

describe("expression dependency extraction", () => {
  it("collects root identifiers from member chains and calls using the AST", () => {
    expect(
      roots("contains(Q1.selected[*].value, Target.value) && Q2.presented"),
    ).toEqual(["Q1", "Q2", "Target", "contains"]);
  });

  it("filters referenced roots to known program dependencies", () => {
    expect(
      deps(
        'contains(Q1, 1) && helper.value && session.device.type == "mobile"',
        ["Q1", "helper"],
      ),
    ).toEqual(["Q1", "helper"]);
  });

  it("does not take a function for an element of its name", () => {
    expect(deps("year(today()) - year.value", ["year", "today"])).toEqual([
      "year",
    ]);
    expect(deps("year(born.value)", ["year", "born"])).toEqual(["born"]);
  });

  it("walks filtered list comprehensions without treating iterator variables as dependencies", () => {
    const expression =
      "length([for row in Q14a.rows : row if contains([16, 17], row.value) && contains([1, 2], Q14a.value[row.value])]) == 0";

    expect(deps(expression, ["Q14a", "row"])).toEqual(["Q14a"]);
  });

  it("walks selected-code comprehensions and keeps the loop value local", () => {
    const expression =
      "length([for value in Q14b : value if contains([16, 17, 18], value)]) == 0";

    expect(deps(expression, ["Q14b", "value"])).toEqual(["Q14b"]);
  });

  it("walks computed member indexes that reference external dependencies", () => {
    expect(
      deps("Q14a.value[selectedRow.value] == Q15.value", [
        "Q14a",
        "selectedRow",
        "Q15",
      ]),
    ).toEqual(["Q14a", "Q15", "selectedRow"]);
  });

  it("walks object comprehensions with key/value iterator scope", () => {
    const expression =
      "{for key, row in Q14a.rows : row.value => Q14a.value[row.value] if contains(AllowedRows, row.value)}";

    expect(deps(expression, ["Q14a", "AllowedRows", "row", "key"])).toEqual([
      "AllowedRows",
      "Q14a",
    ]);
  });

  it("walks template expression slots", () => {
    expect(
      deps("`Selected ${Q1.selected.label} for ${brand.label}`", [
        "Q1",
        "brand",
      ]),
    ).toEqual(["Q1", "brand"]);
  });

  it("returns no dependencies for unparseable expressions", () => {
    expect(deps("@@@", ["Q1"])).toEqual([]);
  });
});
