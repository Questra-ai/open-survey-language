import { describe, expect, it } from "vitest";
import {
  compileHcl,
  createTranslationIndex,
  parseTranslationFile,
  ProgramSchema,
  serializeProgramToHcl,
  translatableFields,
  verifyProgram,
  type Program,
} from "../index.ts";

async function parseProgram(source: string): Promise<Program> {
  const result = await compileHcl(source);
  expect(result.error, source).toBeUndefined();
  return ProgramSchema.parse(result.program);
}

describe("confirmation, elapsedSeconds and scoped allowBack", () => {
  it("compiles, verifies, translates and round-trips confirmation across question families", async () => {
    const source = `metadata {
  name      = "Study"
  locale    = "en-US"
  allowBack = true
}

group "screener" {
  allowBack = false

  radio "S1" {
    prompt  = "How often do you review cases?"
    choices = [{ value = 1, label = "Daily" }, { value = 2, label = "Rarely" }]
    confirmation = [
      { when = S1.value == 2, message = "You selected **\${S1.selected.label}**. Submit again to confirm." }
    ]
  }
}

page "openEndPage" {
  allowBack = true

  text "OE1" {
    prompt   = "Anything else to share?"
    optional = true
    confirmation = [
      { when = !OE1.answered, message = "You left this blank. Submit again if you have nothing to add." },
      { when = OE1.answered && length(regexall("[^ \\t\\n\\r]+", OE1.value)) < 3, message = "Could you add a bit more detail?" }
    ]
  }
}

custom "Heat" {
  prompt    = "Click areas of interest."
  component = "acme/heatmap"
  outputs   = { clicks = { type = "integer", minimum = 0 } }
  confirmation = [
    { when = Heat.clicks == 0, message = "No areas clicked — submit again to continue anyway." }
  ]
}

var "screenTimes" {
  expression = {
    S1          = S1.elapsedSeconds
    openEndPage = openEndPage.elapsedSeconds
    Heat        = Heat.elapsedSeconds
  }
}
`;
    const program = await parseProgram(source);
    expect(verifyProgram(program).triage).toEqual([]);
    expect(await parseProgram(serializeProgramToHcl(program))).toEqual(program);

    const fields = translatableFields(program).map(
      (f) => `${f.element}:${f.field}`,
    );
    expect(fields).toContain("S1:confirmation.0.message");
    expect(fields).toContain("OE1:confirmation.0.message");
    expect(fields).toContain("OE1:confirmation.1.message");
    expect(fields).toContain("Heat:confirmation.0.message");

    const { file, errors } = parseTranslationFile({
      format: "osl-translations/0",
      locale: "fr",
      translations: {
        "@metadata": { name: "Étude" },
        S1: {
          prompt: "À quelle fréquence examinez-vous des dossiers ?",
          "choices.1.label": "Quotidiennement",
          "choices.2.label": "Rarement",
          "confirmation.0.message":
            "Vous avez choisi **${S1.selected.label}**. Soumettez à nouveau pour confirmer.",
        },
        OE1: {
          prompt: "Autre chose à partager ?",
          "confirmation.0.message":
            "Vous avez laissé ce champ vide. Soumettez à nouveau pour continuer.",
          "confirmation.1.message": "Pourriez-vous ajouter plus de détails ?",
        },
        Heat: {
          prompt: "Cliquez sur les zones d'intérêt.",
          "confirmation.0.message":
            "Aucune zone cliquée — soumettez à nouveau pour continuer.",
        },
      },
    });
    expect(errors).toEqual([]);
    const index = createTranslationIndex(program, [file!]);
    expect(index.report().complete).toBe(true);
    expect(verifyProgram(program, { translations: [file!] }).triage).toEqual(
      [],
    );
  });

  it("rejects malformed confirmation rules and non-boolean allowBack", async () => {
    const invalid = [
      'text "Q" {\n  prompt = "Q"\n  confirmation = [{ when = !Q.answered }]\n}\n',
      'text "Q" {\n  prompt = "Q"\n  confirmation = [{ when = !Q.answered, message = "   " }]\n}\n',
      'text "Q" {\n  prompt = "Q"\n  confirmation = [{ expression = !Q.answered, message = "Confirm?" }]\n}\n',
      'page "P" {\n  allowBack = "no"\n}\n',
      'group "G" {\n  allowBack = 1\n}\n',
    ];
    for (const source of invalid) {
      const compiled = await compileHcl(source);
      const failed =
        compiled.error !== undefined ||
        !ProgramSchema.safeParse(compiled.program).success;
      expect(failed, source).toBe(true);
    }
  });

  it("typechecks confirmation conditions and narrows redundant confirmation rules", async () => {
    const nonBoolean = await parseProgram(
      'number "N" {\n  prompt = "How many?"\n  confirmation = [{ when = N.value, message = "Really?" }]\n}\n',
    );
    expect(
      verifyProgram(nonBoolean).triage.map((t) => [t.path, t.level]),
    ).toEqual([["program[0].confirmation[0].when", "low"]]);

    const narrowed = await parseProgram(`radio "Gate" {
  prompt  = "Pick"
  choices = [{ value = 1, label = "One" }, { value = 2, label = "Two" }]
}
skip "PassOne" {
  when = Gate.value == 1
  to   = Done
}
radio "FollowUp" {
  prompt  = "Follow up"
  choices = [{ value = 1, label = "A" }, { value = 2, label = "B" }]
  confirmation = [
    { when = Gate.value == 1, message = "Unreachable prompt" }
  ]
}
display "Done" {
  content = "Thanks"
}
`);
    expect(verifyProgram(narrowed).triage.map((t) => [t.path, t.code])).toEqual(
      [["program[2].confirmation[0].when", "condition-always-false"]],
    );
  });

  it("rejects elapsedSeconds on non-screen, non-presented elements", async () => {
    const bad = await parseProgram(`group "G" {
  display "D" {
    content = "Hello"
  }
}
var "T" {
  expression = G.elapsedSeconds
}
`);
    expect(verifyProgram(bad).triage[0]?.reasons[0]).toContain(
      'group does not expose ".elapsedSeconds"',
    );
  });
});
