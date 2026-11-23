import { describe, expect, it } from "vitest";
import {
  ProgramSchema,
  compileHcl,
  serializeProgramToHcl,
  verifyProgram,
  type Program,
} from "./index.ts";

async function program(source: string): Promise<Program> {
  const result = await compileHcl(source);
  expect(result.error).toBeUndefined();
  return ProgramSchema.parse(result.program);
}

const survey = (fields: {
  name?: string;
  placeholder?: string;
  prefix?: string;
  suffix?: string;
  label?: string;
}) => `metadata {
  name = ${fields.name ?? '"Study"'}
}

text "city" {
  prompt      = "Which city do you live in?"
  placeholder = ${fields.placeholder ?? '"City"'}
}

number "spend" {
  prompt = "How much did ${"${city.value}"} cost you?"
  prefix = ${fields.prefix ?? '"$"'}
  suffix = ${fields.suffix ?? '"per month"'}
}

numberGrid "split" {
  prompt = "Split your spend."
  rows   = [{ value = "food", label = "Food" }, { value = "rent", label = "Rent" }]
  prefix = ${fields.prefix ?? '"$"'}
  suffix = ${fields.suffix ?? '"per month"'}
}

outcome "tooYoung" {
  disposition = "screenOut"
  label       = ${fields.label ?? '"Under 18"'}
  message     = "Thank you, ${"${city.value}"} is outside the study."
}
`;

describe("plain text fields", () => {
  it("refuses a pipe in every plain-text field, located at the pipe", async () => {
    for (const [fields, location, attribute] of [
      [{ name: '"Study of ${city.value}"' }, "2,20-22", "name"],
      [{ placeholder: '"Such as ${city.value}"' }, "7,26-28", "placeholder"],
      [{ placeholder: '"Such as ${nowhere.value}"' }, "7,26-28", "placeholder"],
      [{ prefix: '"${city.value} $"' }, "12,13-15", "prefix"],
      [{ suffix: '"in ${city.value}"' }, "13,16-18", "suffix"],
      [{ label: '"Outside ${city.value}"' }, "25,26-28", "label"],
      [{ suffix: '"%{ if true }each%{ endif }"' }, "13,13-15", "suffix"],
    ] as const) {
      const result = await compileHcl(survey(fields));
      expect(result.program, attribute).toBeUndefined();
      expect(result.error, attribute).toContain(
        `HCL compile error: survey.osl:${location}: ${attribute} is plain text`,
      );
    }
  });

  it("refuses an expression written where plain text belongs, located at the value", async () => {
    for (const [fields, location, attribute] of [
      [{ placeholder: "city.value" }, "7,17-27", "placeholder"],
      [{ suffix: '"${city.value}"' }, "13,13-15", "suffix"],
      [{ label: "tooYoung" }, "25,17-25", "label"],
    ] as const) {
      const result = await compileHcl(survey(fields));
      expect(result.program, attribute).toBeUndefined();
      expect(result.error, attribute).toContain(
        `HCL compile error: survey.osl:${location}: ${attribute} is plain text`,
      );
    }
  });

  it("keeps plain text as written, and content beside it still pipes", async () => {
    const p = await program(survey({}));
    expect(p[0]).toMatchObject({ name: "Study" });
    expect(p[1]).toMatchObject({ placeholder: "City" });
    expect(p[2]).toMatchObject({ prefix: "$", suffix: "per month" });
    expect(p[4]).toMatchObject({ label: "Under 18" });
    expect(verifyProgram(p).triage).toEqual([]);
  });

  it("reads the HCL escapes as literal text and writes them back", async () => {
    const p = await program(
      survey({
        name: '"Costs in $${currency}"',
        placeholder: '"For example $${amount}"',
        prefix: '"$5 {x} $"',
        suffix: '"100%%{rate}"',
        label: '"Under $${age}"',
      }),
    );
    expect(p[0]).toMatchObject({ name: "Costs in ${currency}" });
    expect(p[1]).toMatchObject({ placeholder: "For example ${amount}" });
    expect(p[2]).toMatchObject({ prefix: "$5 {x} $", suffix: "100%{rate}" });
    expect(p[3]).toMatchObject({ prefix: "$5 {x} $", suffix: "100%{rate}" });
    expect(p[4]).toMatchObject({ label: "Under ${age}" });
    // Literal text is never read as a pipe, so nothing in it is a reference.
    expect(verifyProgram(p).triage).toEqual([]);

    const hcl = serializeProgramToHcl(p);
    expect(hcl).toContain('placeholder = "For example $${amount}"');
    expect(hcl).toContain('suffix = "100%%{rate}"');
    expect(await program(hcl)).toEqual(p);
  });
});
