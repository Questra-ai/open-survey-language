import { describe, expect, it } from "vitest";
import { compileHcl } from "../index.ts";
import { ProgramSchema } from "../types.ts";
import { verifyProgram } from "../verifier.ts";

/** Every finding, as `[path, level, reasons]`. */
async function findings(source: string) {
  const result = await compileHcl(source);
  expect(result.error).toBeUndefined();
  return verifyProgram(ProgramSchema.parse(result.program)).triage.map((t) => [
    t.path,
    t.level,
    t.reasons,
  ]);
}

const design = `table "phoneDesign" {
  from    = file("phone-design.csv")
  columns = { version = "number", task = "number", concept = "number", brand = "text", price = "number" }
}
pick "phoneSet" {
  from = phoneDesign.versions
}
forEach "phoneTask" {
  over = phoneSet.value[0].tasks

  conjoint "preferred" {
    prompt     = "Which of these phones would you choose?"
    profiles   = phoneTask.item
    attributes = [
      { name = "brand", label = "Brand", levels = [{ value = "acme", label = "Acme" }, { value = "bolt", label = "Bolt" }] },
      { name = "price", label = "Price", levels = [{ value = 399, label = "$399" }, { value = 499, label = "$499" }] }
    ]
    noneLabel = "I would not choose any of these"
  }
}
radio "region" {
  prompt  = "Where do you live?"
  choices = [{ value = 1, label = "North" }, { value = 2, label = "South" }]
}
text "city" {
  prompt = "Which city?"
}
table "stores" {
  rows    = [{ code = "n1", region = "North", open = true }, { code = "s1", region = "South", open = false }]
  columns = { code = "text", region = "text", open = "boolean" }
}
table "plain" {
  rows = [{ code = "n1", region = "North" }]
}
pick "segment" {
  from = region.choices
}`;

const at = "program[8].expression";
const withVar = (expression: string) => `${design}
var "probe" {
  expression = ${expression}
}`;
const reasons = async (expression: string) =>
  (await findings(withVar(expression)))
    .filter(([path]) => path === at)
    .flatMap(([, , found]) => found as string[]);

describe("a comparison of values of different types", () => {
  it("reports a conjoint's value compared with text, pointing to .none", async () => {
    expect(
      await reasons(
        `length([for pass in phoneTask : pass if pass.preferred.value == "none"])`,
      ),
    ).toEqual([
      '`==` compares values of one type; `pass.preferred.value` is a number and `"none"` is text, so they are never equal. A conjoint\'s `.value` is the number of the chosen profile, and null when the none option was chosen: to test the none option, read `.none`',
    ]);
  });

  it("reports a cell of a table that declares its columns compared with a value of another type", async () => {
    expect(
      await reasons(
        `[for s in rows(stores) : s.code if s.region == segment.value[0].value]`,
      ),
    ).toEqual([
      "`==` compares values of one type; `s.region` is text and `segment.value[0].value` is a number, so they are never equal",
    ]);
    expect(
      await reasons(`lookupRow(stores, "code", "n1").region != 3`),
    ).toEqual([
      '`!=` compares values of one type; `lookupRow(stores, "code", "n1").region` is text and `3` is a number, so they always differ',
    ]);
  });

  it("reads the key of a `for` over a list as the item's index", async () => {
    expect(await reasons(`[for i, s in ["a", "b"] : s if i == "a"]`)).toEqual([
      '`==` compares values of one type; `i` is a number and `"a"` is text, so they are never equal',
    ]);
  });

  it("reports an order between text and a number", async () => {
    expect(await reasons(`city.value < 3`)).toEqual([
      "`<` compares values of one type; `city.value` is text and `3` is a number, so no order holds between them",
    ]);
  });

  it("leaves values of one type, null and values of unknown type unreported", async () => {
    for (const expression of [
      `region.value == 1`,
      `city.value == "Paris"`,
      `region.value != null`,
      `length([for pass in phoneTask : pass if pass.preferred.none])`,
      `[for s in rows(stores) : s.code if s.region == segment.value[0].label]`,
      `[for s in rows(plain) : s.code if s.region == 3]`,
      `lookup(stores, "code", "n1", "region") == 3`,
      `region.value + 1 == 2`,
      `[for i, s in ["a", "b"] : s if i == 1]`,
      `[for s in rows(stores) : s.code if s.open]`,
    ])
      expect(await reasons(expression), expression).toEqual([]);
  });
});
