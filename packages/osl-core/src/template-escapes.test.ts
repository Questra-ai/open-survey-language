import { describe, expect, it } from "vitest";
import {
  Expressions,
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

const triage = (p: Program) =>
  verifyProgram(p).triage.map((t) => [t.path, t.reasons]);

// `$${` writes a literal `${` in every HCL quoted string, so neither escape
// below is a slot; `${city.value}` beside them is.
const survey = `text "city" {
  prompt = "Which city do you live in?"
}

radio "code" {
  prompt  = "Type $\${name} in the box, as on \${city.value} forms."
  choices = [{ value = 1, label = "Yes, $\${name}" }, { value = 2, label = "No" }]
}

display "rate" {
  content = "Rates such as 100%%{rate} and $\${amount} are shown as written."
}

text "greeting" {
  prompt  = "How should we greet you?"
  default = "Costs $\${amount} in \${city.value}"
}
`;

describe("HCL escapes in content and templates", () => {
  it("reads $${ in content as literal text, not as a slot", async () => {
    const p = await program(survey);
    expect(triage(p)).toEqual([]);
  });

  it("still checks a slot written beside an escape", async () => {
    const p = await program(
      survey.replace(
        "as on ${city.value} forms",
        "as on ${nowhere.value} forms",
      ),
    );
    expect(triage(p)).toEqual([
      [
        "program[1].prompt",
        ['expression references undeclared identifier "nowhere"'],
      ],
    ]);
  });

  it("reads $${ in a quoted template expression as literal text", async () => {
    const p = await program(survey);
    const parsed = Expressions.parseExpression(
      (p[3] as { default: string }).default,
    );
    expect(parsed).toMatchObject({
      ok: true,
      node: {
        t: "tpl",
        quasis: ["Costs ${amount} in ", ""],
        exprs: [{ t: "member", prop: "value" }],
      },
    });
  });

  it("keeps a backslash in a quoted template expression as text", async () => {
    const p = await program(
      survey.replace("Costs", () => "C:\\\\temp\\\\new `x`"),
    );
    const parsed = Expressions.parseExpression(
      (p[3] as { default: string }).default,
    );
    expect(parsed).toMatchObject({
      ok: true,
      node: { t: "tpl", quasis: ["C:\\temp\\new `x` ${amount} in ", ""] },
    });
  });

  it("writes the escapes back, and the survey reads back the same", async () => {
    const p = await program(survey.slice(0, survey.indexOf('text "greeting"')));
    const hcl = serializeProgramToHcl(p);
    expect(hcl).toContain(
      'prompt = "Type $${name} in the box, as on ${city.value} forms."',
    );
    expect(hcl).toContain(
      'content = "Rates such as 100%%{rate} and $${amount} are shown as written."',
    );
    expect(await program(hcl)).toEqual(p);
  });
});
