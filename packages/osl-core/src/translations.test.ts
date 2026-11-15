import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  METADATA_ELEMENT,
  ProgramSchema,
  compileHcl,
  createTranslationIndex,
  extractTranslationFile,
  localeFallbackChain,
  localizeProgram,
  localizedText,
  mergeTranslations,
  parseTranslationFile,
  serializeProgramToHcl,
  serializeTranslationFile,
  templateReferences,
  translatableFields,
  translationReport,
  verifyProgram,
  type Program,
  type TranslationFile,
} from "./index.ts";

async function program(source: string): Promise<Program> {
  const result = await compileHcl(source);
  expect(result.error).toBeUndefined();
  return ProgramSchema.parse(result.program);
}
const example = readFileSync("examples/translations.osl", "utf8");
const germanJson = readFileSync(
  "examples/translations.de.translations.json",
  "utf8",
);
function german(): TranslationFile {
  const parsed = parseTranslationFile(germanJson, "de.translations.json");
  expect(parsed.errors).toEqual([]);
  return parsed.file!;
}
const findings = (p: Program, files: TranslationFile[] = []) =>
  verifyProgram(p, { translations: files }).triage.map((f) => ({
    path: f.path,
    level: f.level,
    reasons: f.reasons,
  }));

describe("translatable fields", () => {
  it("derives every human-readable field from the schemas, keyed by identity", async () => {
    const p = await program(`metadata {
  name = "Study"
}
image "logo" {
  source = "https://example.com/logo.png"
  mimeType = "image/png"
  alt = "Company logo"
}
choiceList "brands" {
  choices = [{ value = 1, label = "One" }, { value = "two", label = "Two" }]
}
oneOf "pick" {
  prompt = "Pick <img src=\\"\${logo.source}\\" alt=\\"\${logo.alt}\\">"
  instructions = "Choose one."
  choices = [
    { value = true, label = "Yes", otherSpecify = { prompt = "Why?" } },
    { value = false, label = "No", terminate = { code = "out", message = "Bye" } }
  ]
  noAnswer = { code = "dk", label = "Don't know" }
  validation = [{ expression = pick.value != null, message = "Required" }]
}
oneOf "fromList" {
  prompt = "Which brand?"
  choices = { kind = "fromList", listName = "brands" }
}
matrix "grid" {
  prompt = "Rate"
  rows = [{ value = "r1", label = "Row one" }]
  cols = [{ value = 1, label = "Low" }]
  answer = { kind = "pickOne" }
}
group "g" {
  present "note" {
    content = "<p>Thanks</p>"
  }
}
terminationReason "out" {
  label = "Screened out"
}
`);
    const fields = translatableFields(p);
    expect(fields.map((f) => `${f.element}:${f.field}`)).toEqual([
      "@metadata:name",
      "logo:alt",
      "brands:choices.1.label",
      "brands:choices.two.label",
      "pick:choices.true.label",
      "pick:choices.true.otherSpecify.prompt",
      "pick:choices.false.label",
      "pick:choices.false.terminate.message",
      "pick:prompt",
      "pick:instructions",
      "pick:validation.0.message",
      "pick:noAnswer.label",
      "fromList:prompt",
      "grid:rows.r1.label",
      "grid:cols.1.label",
      "grid:prompt",
      "note:content",
      "out:label",
    ]);
    expect(fields.find((f) => f.element === "note")).toMatchObject({
      kind: "present",
      text: "<p>Thanks</p>",
      templated: true,
      resourcePath: "program[6].body[0]",
      path: "program[6].body[0].content",
    });
    expect(fields.find((f) => f.field === "alt")?.templated).toBe(false);
    expect(fields.find((f) => f.field === "choices.true.label")?.path).toBe(
      "program[3].choices.choices[0].label",
    );
    // No locales declared and no translations: nothing to report.
    expect(translationReport(p)).toMatchObject({
      sourceLocale: "en-US",
      targetLocales: [],
      fields: 18,
      locales: {},
      complete: true,
    });
  });
});

describe("two-locale example", () => {
  it("compiles inline translations, flattening nested objects, and round-trips", async () => {
    const p = await program(example);
    expect(p[0]).toMatchObject({
      kind: "metadata",
      locale: "en",
      locales: ["fr", "de"],
      translations: { fr: { name: "Activités locales" } },
    });
    const activities = p.find(
      (r) => r.kind === "manyOf" && r.name === "activities",
    )!;
    expect(activities.translations).toEqual({
      fr: {
        "choices.cycling.label": "Vélo",
        "choices.none.label": "Aucune de ces activités",
        "choices.walking.label": "Marche",
        instructions: "Sélectionnez toutes les réponses qui conviennent.",
        prompt:
          "Vous avez répondu ${frequency.selected.label}. Quelles activités avez-vous essayées ?",
      },
    });
    expect(await program(serializeProgramToHcl(p))).toEqual(p);
  });

  it("reports missing translations per locale and resolves them once the file is supplied", async () => {
    const p = await program(example);
    const alone = translationReport(p);
    expect(alone.sourceLocale).toBe("en");
    expect(alone.targetLocales).toEqual(["fr", "de"]);
    expect(alone.fields).toBe(12);
    expect(alone.locales.fr).toMatchObject({
      declared: true,
      total: 12,
      translated: 12,
      missing: [],
      orphaned: [],
      mismatched: [],
      complete: true,
    });
    expect(alone.locales.de!.translated).toBe(0);
    expect(alone.locales.de!.complete).toBe(false);
    expect(
      alone.locales.de!.missing.map((m) => `${m.element}:${m.field}`),
    ).toEqual([
      "@metadata:name",
      "inactive:label",
      "frequency:choices.weekly.label",
      "frequency:choices.monthly.label",
      "frequency:choices.rarely.label",
      "frequency:prompt",
      "activities:choices.walking.label",
      "activities:choices.cycling.label",
      "activities:choices.none.label",
      "activities:prompt",
      "activities:instructions",
      "noActivities:message",
    ]);
    expect(alone.locales.de!.missing[5]).toEqual({
      element: "frequency",
      kind: "oneOf",
      field: "prompt",
      text: "How often do you take part in local activities?",
      path: "program[2].prompt",
    });
    expect(alone.complete).toBe(false);
    // The verifier reports the same thing: one warning per element and locale.
    const warned = findings(p);
    expect(warned.map((f) => f.level)).toEqual(Array(5).fill("medium"));
    expect(warned[2]).toEqual({
      path: "program[2].translations",
      level: "medium",
      reasons: [
        'missing de translation for 4 of 4 human-readable fields of oneOf "frequency": choices.weekly.label, choices.monthly.label, choices.rarely.label, prompt',
      ],
    });
    expect(verifyProgram(p).lowCount).toBe(0);

    const complete = translationReport(p, [german()]);
    expect(complete.complete).toBe(true);
    expect(complete.locales.de).toMatchObject({
      translated: 12,
      missing: [],
      orphaned: [],
      mismatched: [],
    });
    expect(findings(p, [german()])).toEqual([]);
  });

  it("resolves localized text with fallback information", async () => {
    const p = await program(example);
    const index = createTranslationIndex(p, [german()]);
    expect(index.resolve("frequency", "prompt", "fr")).toEqual({
      text: "À quelle fréquence participez-vous à des activités locales ?",
      requested: "fr",
      locale: "fr",
      origin: "inline",
      fallback: false,
    });
    expect(index.resolve("frequency", "choices.weekly.label", "de")).toEqual({
      text: "Jede Woche",
      requested: "de",
      locale: "de",
      origin: "file",
      file: "de.translations.json",
      fallback: false,
    });
    // A regional locale falls back to its parent, then to the source.
    expect(index.resolve(METADATA_ELEMENT, "name", "fr-CA")).toEqual({
      text: "Activités locales",
      requested: "fr-CA",
      locale: "fr",
      origin: "inline",
      fallback: true,
    });
    expect(index.resolve("frequency", "prompt", "es")).toEqual({
      text: "How often do you take part in local activities?",
      requested: "es",
      locale: "en",
      origin: "source",
      fallback: true,
    });
    expect(index.resolve("frequency", "prompt", "en")).toMatchObject({
      origin: "source",
      fallback: false,
    });
    expect(index.resolve("frequency", "nope", "fr")).toBeUndefined();
    expect(index.resolve("nope", "prompt", "fr")).toBeUndefined();
    expect(localizedText(p, "noActivities", "message", "de")).toMatchObject({
      origin: "source",
      fallback: true,
    });
    expect(localeFallbackChain("zh-Hant-TW")).toEqual([
      "zh-Hant-TW",
      "zh-Hant",
      "zh",
    ]);
  });

  it("localizes a program without changing anything but human-readable text", async () => {
    const p = await program(example);
    const de = localizeProgram(p, "de", [german()]);
    expect(ProgramSchema.parse(de)).toEqual(de);
    expect(de[0]).toMatchObject({ name: "Aktivitäten vor Ort", locale: "en" });
    const frequency = de.find(
      (r) => r.kind === "oneOf" && r.name === "frequency",
    )!;
    expect(frequency).toMatchObject({
      prompt: "Wie oft nehmen Sie an Aktivitäten vor Ort teil?",
      choices: {
        kind: "static",
        choices: [
          { value: "weekly", label: "Jede Woche" },
          { value: "monthly", label: "Jeden Monat" },
          { value: "rarely", label: "Selten" },
        ],
      },
    });
    expect(verifyProgram(de, { translations: [german()] }).lowCount).toBe(0);
    // Only the 12 translatable strings differ from the source program.
    const flat = (x: Program) => JSON.stringify(x).split('"');
    const source = flat(p);
    expect(flat(de).filter((part, i) => part !== source[i]).length).toBe(12);
    expect(localizeProgram(p, "en")).toEqual(p);
    expect(localizeProgram(p, "es")).toEqual(p);
  });

  it("merges files inline (files win) and extracts a file back out", async () => {
    const p = await program(example);
    const override: TranslationFile = {
      name: "late.translations.json",
      locale: "fr",
      translations: { frequency: { prompt: "Fréquence ?" } },
    };
    const merged = mergeTranslations(p, [german(), override]);
    expect(await program(serializeProgramToHcl(merged))).toEqual(merged);
    expect(translationReport(merged).complete).toBe(true);
    expect(verifyProgram(merged).triage).toEqual([]);
    const index = createTranslationIndex(p, [german(), override]);
    expect(index.resolve("frequency", "prompt", "fr")).toMatchObject({
      text: "Fréquence ?",
      origin: "file",
      file: "late.translations.json",
    });
    expect(
      createTranslationIndex(merged).resolve("frequency", "prompt", "fr"),
    ).toMatchObject({ text: "Fréquence ?", origin: "inline" });
    const extracted = extractTranslationFile(merged, "de");
    expect(extracted.translations).toEqual(german().translations);
    const reparsed = parseTranslationFile(serializeTranslationFile(extracted));
    expect(reparsed.file).toEqual(extracted);
  });
});

describe("translation diagnostics", () => {
  const base = (translations: string, locales = '["fr"]') => `metadata {
  name = "S"
  locale = "en"
  locales = ${locales}
  translations = { fr = { name = "S" } }
}
scalar "age" {
  scalar = "integer"
  prompt = "How old are you, \${session.device_type}?"
  translations = ${translations}
}
`;
  it("flags orphaned keys, mismatched references, undeclared and source locales", async () => {
    const orphan = await program(
      base(
        '{ fr = { prompt = "Âge, ${session.device_type} ?", promt = "x" } }',
      ),
    );
    expect(findings(orphan)).toEqual([
      {
        path: 'program[1].translations["fr"]["promt"]',
        level: "medium",
        reasons: [
          'orphaned fr translation: "promt" is not a human-readable field of scalar "age". Translatable fields: prompt',
        ],
      },
    ]);
    expect(translationReport(orphan).locales.fr!.orphaned).toEqual([
      {
        element: "age",
        field: "promt",
        reason: "unknownField",
        origin: "inline",
      },
    ]);

    const mismatch = await program(base('{ fr = { prompt = "Quel âge ?" } }'));
    expect(findings(mismatch)).toEqual([
      {
        path: 'program[1].translations["fr"]["prompt"]',
        level: "low",
        reasons: [
          'fr translation of "prompt" must keep the same references as the source text of scalar "age": expected ${session.device_type}; found none',
        ],
      },
    ]);
    expect(translationReport(mismatch).locales.fr).toMatchObject({
      complete: false,
      mismatched: [
        {
          element: "age",
          field: "prompt",
          expected: ["session.device_type"],
          actual: [],
          origin: "inline",
        },
      ],
    });
    // Order, spacing and repetition of references do not matter; the set does.
    expect(templateReferences("${ a.b } and ${c} and ${a.b}")).toEqual([
      "a.b",
      "c",
    ]);
    const reordered = await program(
      base(
        '{ fr = { prompt = "${ session.device_type } : âge ? (${session.device_type})" } }',
      ),
    );
    expect(findings(reordered)).toEqual([]);

    const other = await program(
      base(
        '{ fr = { prompt = "${session.device_type}" }, es = { prompt = "${session.device_type}" }, en = { prompt = "${session.device_type}" } }',
      ),
    );
    expect(findings(other).map((f) => [f.path, f.level, f.reasons[0]])).toEqual(
      [
        [
          'program[1].translations["en"]',
          "medium",
          '"en" is the source locale (metadata.locale); edit the field itself instead of translating it',
        ],
        [
          'program[1].translations["es"]',
          "medium",
          'translations are given for locale "es" but metadata.locales does not list it',
        ],
      ],
    );
    expect(translationReport(other).undeclaredLocales).toEqual(["es"]);

    // A parent of a declared regional locale is a legitimate base, not undeclared.
    const regional = await program(
      base('{ fr = { prompt = "${session.device_type}" } }', '["fr-CA"]'),
    );
    const report = translationReport(regional);
    expect(report.undeclaredLocales).toEqual([]);
    expect(report.locales["fr-CA"]).toMatchObject({
      translated: 2,
      inherited: 2,
      complete: true,
    });
    expect(findings(regional)).toEqual([]);
  });

  it("checks references inside translated text like any content", async () => {
    const p = await program(
      base('{ fr = { prompt = "${session.device_type} ${missing.value}" } }'),
    );
    const reasons = findings(p).flatMap((f) =>
      f.reasons.map((r) => [f.path, r]),
    );
    expect(
      reasons.some(
        ([path, reason]) =>
          path === 'program[1].translations["fr"]["prompt"]' &&
          reason!.includes("missing"),
      ),
    ).toBe(true);
    expect(verifyProgram(p).lowCount).toBeGreaterThan(0);
  });

  it("reports file problems against the file", async () => {
    const p = await program(
      base('{ fr = { prompt = "${session.device_type}" } }'),
    );
    const file: TranslationFile = {
      name: "it.translations.json",
      locale: "it",
      source: "de",
      translations: {
        ghost: { prompt: "?" },
        age: { prompt: "Età?", label: "x" },
      },
    };
    expect(
      findings(p, [file]).map((f) => [f.path, f.level, ...f.reasons]),
    ).toEqual([
      [
        'translations["it"]["age"]["prompt"]',
        "low",
        'it translation of "prompt" in translation file it.translations.json must keep the same references as the source text of scalar "age": expected ${session.device_type}; found none',
      ],
      [
        'translations["it"]',
        "medium",
        'translation file it.translations.json targets locale "it" but metadata.locales does not list it',
        'translation file it.translations.json was translated from "de" but the source locale (metadata.locale) is "en"',
      ],
      [
        'translations["it"]["age"]["label"]',
        "medium",
        'orphaned it translation in translation file it.translations.json: "label" is not a human-readable field of scalar "age". Translatable fields: prompt',
      ],
      [
        'translations["it"]["ghost"]["prompt"]',
        "medium",
        'orphaned it translation in translation file it.translations.json: there is no element "ghost"',
      ],
    ]);
  });

  it("validates metadata.locales, inline shape and translation files", async () => {
    for (const [locales, message] of [
      ['["en"]', "is the source locale"],
      ['["fr", "fr"]', "listed more than once"],
      ['["not a locale"]', "BCP 47"],
    ] as const) {
      const compiled = await compileHcl(base("{}", locales));
      const parsed = ProgramSchema.safeParse(compiled.program);
      expect(parsed.success, locales).toBe(false);
      expect(JSON.stringify(parsed.error?.issues), locales).toContain(message);
    }
    for (const [translations, message] of [
      ['["fr"]', "survey.osl:10,3-15: translations must be an object"],
      [
        '{ "not a locale" = { prompt = "x" } }',
        "survey.osl:10,3-15: translations locale",
      ],
      [
        "{ fr = { prompt = 1 } }",
        'survey.osl:10,3-15: translations fr: "prompt" must be a quoted string',
      ],
      ['{ fr = "x" }', "survey.osl:10,3-15: translations fr must be an object"],
    ] as const) {
      const compiled = await compileHcl(base(translations));
      expect(compiled.error, translations).toContain(message);
    }
    expect(parseTranslationFile("{").errors[0]).toContain("not valid JSON");
    expect(
      parseTranslationFile({ locale: "fr", translations: {} }, "a.json").errors,
    ).toEqual(['a.json: format: Invalid input: expected "osl-translations/0"']);
    // The format tag carries the major version only.
    for (const format of [
      "osl-translations/0.2",
      "osl-translations/0.0",
      "osl-translations/00",
      "osl-translations/v0",
      "osl-translations/-1",
      "osl-translations/0-draft",
      "osl-translations/",
      "osl-translations",
      0,
    ])
      expect(
        parseTranslationFile(
          { format, locale: "fr", translations: {} },
          "a.json",
        ).errors,
        String(format),
      ).toEqual([
        'a.json: format: Invalid input: expected "osl-translations/0"',
      ]);
    for (const major of [1, 2, 10])
      expect(
        parseTranslationFile(
          {
            format: `osl-translations/${major}`,
            locale: "fr",
            translations: {},
          },
          "a.json",
        ).errors,
      ).toEqual([
        `a.json: format: unsupported translation file version ${major}; this tool reads "osl-translations/0"`,
      ]);
    // Members this tooling does not recognise are ignored, never an error.
    expect(
      parseTranslationFile({
        format: "osl-translations/0",
        locale: "fr",
        tool: { name: "a later exporter" },
        reviewed: true,
        translations: { q: { prompt: "Bonjour" } },
      }),
    ).toEqual({
      file: { locale: "fr", translations: { q: { prompt: "Bonjour" } } },
      errors: [],
    });
    expect(
      parseTranslationFile({
        format: "osl-translations/0",
        locale: "fr",
        translations: { q: { prompt: 1 } },
      }).errors,
    ).toEqual(['translations.q: "prompt" must be a string']);
    expect(
      parseTranslationFile({
        format: "osl-translations/0",
        locale: "fr",
        translations: { q: { a: { b: "x" }, "c.d": "y" } },
      }).file,
    ).toEqual({
      locale: "fr",
      translations: { q: { "a.b": "x", "c.d": "y" } },
    });
  });
});
