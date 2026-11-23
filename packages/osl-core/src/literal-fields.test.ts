import { describe, expect, it } from "vitest";
import {
  ProgramSchema,
  compileHcl,
  serializeProgramToHcl,
  verifyProgram,
} from "./index.ts";

async function error(source: string): Promise<string | undefined> {
  const result = await compileHcl(source);
  if (result.error === undefined) expect(result.program).toBeDefined();
  return result.error;
}

async function findings(source: string) {
  const result = await compileHcl(source);
  expect(result.error).toBeUndefined();
  return verifyProgram(ProgramSchema.parse(result.program)).triage.map((t) => [
    t.path,
    t.reasons,
  ]);
}

const city = `text "city" {
  prompt = "Which city do you live in?"
}
`;

const zip = (pattern: string, kind = "text") => `${city}
${kind} "zip" {
  prompt  = "What is your postcode?"
  pattern = ${pattern}${kind === "textList" ? "\n  maxEntries = 2" : ""}${
    kind === "textGrid"
      ? '\n  rows    = [{ value = "home", label = "Home" }]'
      : ""
  }
}
`;

describe("a pattern is fixed text", () => {
  it("refuses a slot in a pattern, located at the slot", async () => {
    for (const [pattern, location] of [
      ['"${city.value}"', "7,14-16"],
      ['"[0-9]{5}${city.value}"', "7,22-24"],
      ['"[0-9]{5}%{ if true }x%{ endif }"', "7,22-24"],
    ] as const) {
      expect(await error(zip(pattern)), pattern).toContain(
        `HCL compile error: survey.osl:${location}: pattern is a regular expression`,
      );
    }
  });

  it("refuses an expression written as a pattern, located at the value", async () => {
    expect(await error(zip("city.value"))).toContain(
      "HCL compile error: survey.osl:7,13-23: pattern is a regular expression",
    );
  });

  it("refuses a slot in the pattern of a list and of a grid", async () => {
    for (const kind of ["textList", "textGrid"])
      expect(await error(zip('"${city.value}"', kind)), kind).toContain(
        "pattern is a regular expression",
      );
  });

  it("accepts anchors, quantifiers and an escaped $ or brace", async () => {
    for (const pattern of [
      '"^[0-9]{5}$"',
      '"[0-9]+\\\\$"',
      '"\\\\$\\\\{[a-z]+\\\\}"',
    ]) {
      expect(await findings(zip(pattern)), pattern).toEqual([]);
      const program = ProgramSchema.parse(
        (await compileHcl(zip(pattern))).program,
      );
      const reparsed = await compileHcl(serializeProgramToHcl(program));
      expect(reparsed.error, pattern).toBeUndefined();
      expect(reparsed.program, pattern).toEqual(program);
    }
  });
});

describe("a choice value, a group key and a table cell are written as they are", () => {
  const radio = (entries: string) => `${city}
radio "brand" {
  prompt  = "Which brand do you buy?"
  choices = [${entries}]
}
`;
  const table = (cell: string) => `${city}
table "stores" {
  columns = { id = "text", visits = "number" }
  rows    = [{ id = ${cell}, visits = 1 }]
}
`;

  it("refuses an expression as a choice value", async () => {
    for (const value of ["city.value", '"${city.value}"', "1 + 2"])
      expect(
        await error(radio(`{ value = ${value}, label = "Acme" }`)),
        value,
      ).toMatch(
        /HCL compile error: survey\.osl:\d+,\d+-\d+: A choice's value is a string, a number or a boolean written as it is, never an expression: `(city\.value|1 ?\+ ?2)` is an expression/,
      );
  });

  it("refuses an expression as a group key", async () => {
    expect(
      await error(
        radio(
          '{ key = domestic, label = "Domestic", choices = [{ value = 1, label = "Acme" }] }',
        ),
      ),
    ).toMatch(
      /HCL compile error: survey\.osl:\d+,\d+-\d+: A choice group's key is a quoted identifier written as it is, such as key = "domestic"; `domestic` is an expression/,
    );
  });

  it("refuses an expression as a table cell", async () => {
    for (const cell of ["city.value", '"${city.value}"'])
      expect(await error(table(cell)), cell).toMatch(
        /HCL compile error: survey\.osl:\d+,\d+-\d+: table "stores" rows\[0\]\.id is a string, a number, a boolean or null written as it is, never an expression: `city\.value` is an expression/,
      );
  });

  it("accepts literal values, keys and cells of every type", async () => {
    expect(
      await findings(
        radio(
          '{ value = -1, label = "None" }, { value = 1.5, label = "Half" }, { value = true, label = "Yes" }, { value = "acme", label = "Acme" }, { key = "domestic", label = "Domestic", choices = [{ value = 2, label = "Bolt" }] }',
        ),
      ),
    ).toEqual([]);
    expect(await findings(table('"store-1"'))).toEqual([]);
  });

  it("keeps an escaped ${ in a value or cell as written, as content does", async () => {
    for (const source of [
      radio('{ value = "$${code}", label = "Acme" }'),
      table('"$${code}"'),
    ]) {
      const result = await compileHcl(source);
      expect(result.error).toBeUndefined();
      const program = ProgramSchema.parse(result.program);
      expect(JSON.stringify(program)).toContain('"$${code}"');
      expect(verifyProgram(program).triage).toEqual([]);
      const again = await compileHcl(serializeProgramToHcl(program));
      expect(again.error).toBeUndefined();
      expect(ProgramSchema.parse(again.program)).toEqual(program);
    }
  });
});
