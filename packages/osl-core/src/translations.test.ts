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
  parseTranslationFile,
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
const frenchJson = readFileSync(
  "examples/translations.fr.translations.json",
  "utf8",
);
function german(): TranslationFile {
  const parsed = parseTranslationFile(germanJson, "de.translations.json");
  expect(parsed.errors).toEqual([]);
  return parsed.file!;
}
function french(): TranslationFile {
  const parsed = parseTranslationFile(frenchJson, "fr.translations.json");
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
choiceList "brands" {
  choices = [{ value = 1, label = "One" }, { value = "two", label = "Two" }]
}
radio "pick" {
  prompt = "Pick ![Company logo](\${file("logo.png").url})"
  instructions = "Choose one."
  choices = [
    { value = true, label = "Yes", otherSpecify = { prompt = "Why?" } },
    {
      key = "exits"
      label = "Leaving"
      choices = [{ value = false, label = "No", terminate = { outcome = out } }]
    }
  ]
  validation = [{ expression = pick.value != null, message = "Required" }]
}
radio "brand" {
  prompt = "Which brand?"
  choices = concat(brands.choices, [{ value = 99, label = "None of them" }])
}
numberGrid "grid" {
  prompt = "Rate"
  rows = [{ value = "r1", label = "Row one", leftLabel = "Cheap", rightLabel = "Dear" }]
  columns = concat(brands.choices, [{ value = 9, label = "Other" }])
  suffix = "%"
}
group "g" {
  display "note" {
    content = "**Thanks**"
  }
}
outcome "out" {
  disposition = "screenOut"
  label = "Screened out"
  message = "Thank you for your time."
}
`);
    const fields = translatableFields(p);
    expect(fields.map((f) => `${f.element}:${f.field}`)).toEqual([
      "@metadata:name",
      "brands:choices.1.label",
      "brands:choices.two.label",
      "pick:choices.true.label",
      "pick:choices.true.otherSpecify.prompt",
      "pick:choices.exits.label",
      "pick:choices.false.label",
      "pick:prompt",
      "pick:instructions",
      "pick:validation.0.message",
      "brand:prompt",
      "brand:choices.99.label",
      "grid:rows.r1.label",
      "grid:rows.r1.leftLabel",
      "grid:rows.r1.rightLabel",
      "grid:prompt",
      "grid:suffix",
      "grid:columns.9.label",
      "note:content",
      "out:message",
    ]);
    expect(fields.find((f) => f.element === "note")).toMatchObject({
      kind: "display",
      text: "**Thanks**",
      templated: true,
      resourcePath: "program[5].body[0]",
      path: "program[5].body[0].content",
    });
    expect(fields.find((f) => f.element === "@metadata")?.templated).toBe(
      false,
    );
    expect(fields.find((f) => f.field === "choices.true.label")?.path).toBe(
      "program[2].choices.choices[0].label",
    );
    // No translations: nothing to report.
    expect(translationReport(p)).toMatchObject({
      sourceLocale: "en-US",
      targetLocales: [],
      fields: 20,
      locales: {},
      complete: true,
    });
  });
});

describe("labels written in a research question's list expressions", () => {
  it("offers maxdiff items, conjoint attributes and levels by value and name, and localizes them in place", async () => {
    const p = await program(`metadata {
  name = "Study"
  locale = "en"
}
choiceList "claims" {
  choices = [{ value = 1, label = "Claim one" }]
}
choiceList "brands" {
  choices = [{ value = "acme", label = "Acme" }]
}
maxdiff "md" {
  prompt = "Most and least?"
  set = []
  items = concat(claims.choices, [{ value = 9, label = "Something else" }])
  mostLabel = "Most"
  leastLabel = "Least"
}
conjoint "byLevels" {
  prompt = "Which?"
  profiles = []
  attributes = [{ name = "brand", label = "Brand", levels = concat(brands.choices, [{ value = "bolt", label = "Bolt" }]) }]
}
conjoint "byAttributes" {
  prompt = "Which?"
  profiles = []
  attributes = concat(shared, [{ name = "price", label = "Price", levels = [{ value = 399, label = "$399" }] }])
}
`);
    const fields = translatableFields(p)
      .filter((f) => f.path.endsWith(".expression"))
      .map((f) => [f.element, f.field, f.text]);
    expect(fields).toEqual([
      ["md", "items.9.label", "Something else"],
      ["byLevels", "attributes.brand.levels.bolt.label", "Bolt"],
      ["byAttributes", "attributes.price.label", "Price"],
      ["byAttributes", "attributes.price.levels.399.label", "$399"],
    ]);
    const parsed = parseTranslationFile(
      JSON.stringify({
        format: "osl-translations/0",
        locale: "de",
        source: "en",
        translations: {
          md: { "items.9.label": "Etwas anderes" },
          byLevels: { "attributes.brand.levels.bolt.label": "Blitz" },
          byAttributes: {
            "attributes.price.label": "Preis",
            "attributes.price.levels.399.label": "399 €",
          },
        },
      }),
      "de.translations.json",
    );
    expect(parsed.errors).toEqual([]);
    const de = localizeProgram(p, "de", [parsed.file!]);
    expect(de[3]).toMatchObject({
      items: {
        kind: "expression",
        expression:
          'concat(claims.choices, [{ value = 9, label = "Etwas anderes" }])',
      },
    });
    expect(de[4]).toMatchObject({
      attributes: {
        choices: [
          {
            levels: {
              expression:
                'concat(brands.choices, [{ value = "bolt", label = "Blitz" }])',
            },
          },
        ],
      },
    });
    expect(de[5]).toMatchObject({
      attributes: {
        expression:
          'concat(shared, [{ name = "price", label = "Preis", levels = [{ value = 399, label = "399 €" }] }])',
      },
    });
  });
});

describe("one choice written in both lists a condition chooses between", () => {
  const scale = (label: string) => `metadata {
  name = "Study"
  locale = "en"
}
checkbox "turned" {
  prompt = "Turned?"
  choices = [{ value = 1, label = "Yes" }]
}
radio "often" {
  prompt = "How often?"
  choices = length(turned.value) > 0 ? [{ value = 1, label = "Never" }, { value = 2, label = "Often" }] : [{ value = 2, label = "Often" }, { value = 1, label = "${label}" }]
}
`;
  const translations = (...fields: [string, string][]) => [
    {
      locale: "de",
      source: "en",
      translations: {
        "@metadata": { name: "Studie" },
        turned: { prompt: "Gedreht?", "choices.1.label": "Ja" },
        often: { prompt: "Wie oft?", ...Object.fromEntries(fields) },
      },
    },
  ];
  const both = translations(
    ["choices.1.label", "Nie"],
    ["choices.2.label", "Oft"],
  );

  it("is one text, translated in both", async () => {
    const p = await program(scale("Never"));
    const index = createTranslationIndex(p, both);
    expect(index.findings()).toEqual([]);
    expect(index.report().locales["de"]).toMatchObject({
      complete: true,
      missing: [],
    });
    expect(index.localize("de")[2]).toMatchObject({
      choices: {
        expression:
          'length(turned.value) > 0 ? [{ value = 1, label = "Nie" }, { value = 2, label = "Oft" }] : [{ value = 2, label = "Oft" }, { value = 1, label = "Nie" }]',
      },
    });
  });

  it("is still reported where the two say different things", async () => {
    const p = await program(scale("Not once"));
    expect(
      createTranslationIndex(p, both)
        .findings()
        .map(({ reason }) => reason),
    ).toEqual([
      'translation key "choices.1.label" addresses more than one field of radio "often"; give the list items distinct values',
    ]);
  });
});

describe("two-locale example", () => {
  it("reports what a partial file is missing and nothing once every file is supplied", async () => {
    const p = await program(example);
    // No translations at all: there is no target locale and nothing to report.
    expect(translationReport(p)).toMatchObject({
      sourceLocale: "en",
      targetLocales: [],
      fields: 11,
      locales: {},
      complete: true,
    });
    expect(findings(p)).toEqual([]);

    // A locale with any translation is a target locale; what it lacks is missing.
    const { frequency: _frequency, ...rest } = german().translations;
    const partial: TranslationFile = {
      ...german(),
      translations: rest,
    };
    const report = translationReport(p, [partial]);
    expect(report.targetLocales).toEqual(["de"]);
    expect(report.complete).toBe(false);
    expect(report.locales.de).toMatchObject({
      total: 11,
      translated: 7,
      orphaned: [],
      mismatched: [],
      complete: false,
    });
    expect(report.locales.de!.missing).toEqual([
      {
        element: "frequency",
        kind: "radio",
        field: "choices.weekly.label",
        text: "Every week",
        path: "program[2].choices.choices[0].label",
      },
      {
        element: "frequency",
        kind: "radio",
        field: "choices.monthly.label",
        text: "Every month",
        path: "program[2].choices.choices[1].label",
      },
      {
        element: "frequency",
        kind: "radio",
        field: "choices.rarely.label",
        text: "Rarely",
        path: "program[2].choices.choices[2].label",
      },
      {
        element: "frequency",
        kind: "radio",
        field: "prompt",
        text: "How often do you take part in local activities?",
        path: "program[2].prompt",
      },
    ]);
    // The verifier reports the same thing: one warning per element and locale.
    expect(findings(p, [partial])).toEqual([
      {
        path: "program[2]",
        level: "medium",
        reasons: [
          'missing de translation for 4 of 4 human-readable fields of radio "frequency": choices.weekly.label, choices.monthly.label, choices.rarely.label, prompt',
        ],
      },
    ]);

    const both = translationReport(p, [french(), german()]);
    expect(both.targetLocales).toEqual(["de", "fr"]);
    expect(both.complete).toBe(true);
    expect(both.locales.fr).toMatchObject({ translated: 11, missing: [] });
    expect(both.locales.de).toMatchObject({ translated: 11, missing: [] });
    expect(findings(p, [french(), german()])).toEqual([]);
  });

  it("resolves localized text with fallback information", async () => {
    const p = await program(example);
    const index = createTranslationIndex(p, [french(), german()]);
    expect(index.resolve("frequency", "prompt", "fr")).toEqual({
      text: "À quelle fréquence participez-vous à des activités locales ?",
      requested: "fr",
      locale: "fr",
      origin: "file",
      file: "fr.translations.json",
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
      origin: "file",
      file: "fr.translations.json",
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
    expect(localizedText(p, "inactive", "message", "de")).toMatchObject({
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
      (r) => r.kind === "radio" && r.name === "frequency",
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
    // Only the 11 translatable strings differ from the source program.
    const flat = (x: Program) => JSON.stringify(x).split('"');
    const source = flat(p);
    expect(flat(de).filter((part, i) => part !== source[i]).length).toBe(11);
    expect(localizeProgram(p, "en")).toEqual(p);
    expect(localizeProgram(p, "es")).toEqual(p);
  });

  it("lets a later file override an earlier one, and extracts a file back out", async () => {
    const p = await program(example);
    const override: TranslationFile = {
      name: "late.translations.json",
      locale: "fr",
      translations: { frequency: { prompt: "Fréquence ?" } },
    };
    const index = createTranslationIndex(p, [french(), german(), override]);
    expect(index.resolve("frequency", "prompt", "fr")).toMatchObject({
      text: "Fréquence ?",
      origin: "file",
      file: "late.translations.json",
    });
    expect(
      index.resolve("frequency", "choices.weekly.label", "fr"),
    ).toMatchObject({ text: "Chaque semaine", file: "fr.translations.json" });
    const extracted = extractTranslationFile(p, "de", [french(), german()]);
    expect(extracted.translations).toEqual(german().translations);
    const reparsed = parseTranslationFile(serializeTranslationFile(extracted));
    expect(reparsed.file).toEqual(extracted);
  });
});

describe("translation diagnostics", () => {
  const p = () =>
    program(`metadata {
  name = "S"
  locale = "en"
}
number "age" {
  integer = true
  prompt = "How old are you, \${session.device.type}?"
}
`);
  const file = (
    locale: string,
    prompt: Record<string, string>,
    name = `${locale}.translations.json`,
  ): TranslationFile => ({
    name,
    locale,
    translations: { "@metadata": { name: "S" }, age: prompt },
  });
  it("flags orphaned keys, mismatched references and the source locale", async () => {
    const orphan = file("fr", {
      prompt: "Âge, ${session.device.type} ?",
      promt: "x",
    });
    expect(findings(await p(), [orphan])).toEqual([
      {
        path: 'translations["fr"]["age"]["promt"]',
        level: "medium",
        reasons: [
          'orphaned fr translation in translation file fr.translations.json: "promt" is not a human-readable field of number "age". Translatable fields: prompt',
        ],
      },
    ]);
    expect(translationReport(await p(), [orphan]).locales.fr!.orphaned).toEqual(
      [
        {
          element: "age",
          field: "promt",
          reason: "unknownField",
          origin: "file",
          file: "fr.translations.json",
        },
      ],
    );

    const mismatch = file("fr", { prompt: "Quel âge ?" });
    expect(findings(await p(), [mismatch])).toEqual([
      {
        path: 'translations["fr"]["age"]["prompt"]',
        level: "low",
        reasons: [
          'fr translation of "prompt" in translation file fr.translations.json must keep the same references as the source text of number "age": expected ${session.device.type}; found none',
        ],
      },
    ]);
    expect(translationReport(await p(), [mismatch]).locales.fr).toMatchObject({
      complete: false,
      mismatched: [
        {
          element: "age",
          field: "prompt",
          expected: ["session.device.type"],
          actual: [],
          origin: "file",
          file: "fr.translations.json",
        },
      ],
    });
    // Order, spacing and repetition of references do not matter; the set does.
    expect(templateReferences("${ a.b } and ${c} and ${a.b}")).toEqual([
      "a.b",
      "c",
    ]);
    const reordered = file("fr", {
      prompt: "${ session.device.type } : âge ? (${session.device.type})",
    });
    expect(findings(await p(), [reordered])).toEqual([]);

    const source = file("en", { prompt: "${session.device.type}" });
    expect(
      findings(await p(), [source]).map((f) => [f.path, f.level, f.reasons[0]]),
    ).toEqual([
      [
        'translations["en"]',
        "medium",
        'translation file en.translations.json targets "en", which is the source locale (metadata.locale)',
      ],
    ]);

    // A regional locale inherits what its parent locale translates.
    const regional = {
      name: "fr-CA.translations.json",
      locale: "fr-CA",
      translations: {},
    };
    const report = translationReport(await p(), [
      file("fr", { prompt: "${session.device.type}" }),
      regional,
    ]);
    expect(report.targetLocales).toEqual(["fr"]);
    expect(
      translationReport(await p(), [
        file("fr", { prompt: "${session.device.type}" }),
        {
          ...regional,
          translations: { "@metadata": { name: "S (Canada)" } },
        },
      ]).locales["fr-CA"],
    ).toMatchObject({ translated: 2, inherited: 1, complete: true });
  });

  it("lets a translation write the sign beside a value its own way", async () => {
    const p = await program(`metadata {
  name = "S"
  locale = "en"
}
number "cost" {
  prompt = "How much did you pay?"
}
display "paid" {
  content = "You paid \${"$"}\${cost.value}."
}
`);
    const fr = (content: string): TranslationFile => ({
      name: "fr.translations.json",
      locale: "fr",
      translations: {
        "@metadata": { name: "S" },
        cost: { prompt: "Combien avez-vous payé ?" },
        paid: { content },
      },
    });
    expect(findings(p, [fr("Vous avez payé ${cost.value} $.")])).toEqual([]);
    // An escape shows its text, so the value is missing.
    expect(findings(p, [fr("Vous avez payé $${cost.value}.")])).toMatchObject([
      { path: 'translations["fr"]["paid"]["content"]', level: "low" },
    ]);
  });

  it("compares a slot whose quoted text reads a value or a condition", async () => {
    const p = await program(`display "paid" {
  content = "Seen on \${session.device.type}"
}
`);
    const reasons = (added: string) =>
      findings(p, [
        {
          name: "fr.translations.json",
          locale: "fr",
          translations: {
            paid: { content: `Vu ${added} sur \${session.device.type}` },
          },
        },
      ]).flatMap((finding) => finding.reasons);
    for (const constant of ['${"5%"}', '${"$${x}"}', "${2}"])
      expect(reasons(constant), constant).toEqual([]);
    for (const added of [
      '${"par ${session.locale}"}',
      '${"par ${nowhere.value}"}',
      '${"%{if nowhere.answered}x%{endif}"}',
    ])
      expect(reasons(added), added).toEqual([
        expect.stringMatching(/must keep the same references .*; found \$\{"/),
      ]);
  });

  it("keeps a highlight passage's unit keys, naming the missing and extra ones", async () => {
    const p = await program(`metadata {
  name = "S"
  locale = "en"
}
textHighlight "claim" {
  prompt = "Mark what you like."
  text = "[Our cleaner](#cleaner) removes [stains](#stains)."
  markers = [{ value = "like", label = "Like" }]
}
`);
    expect(
      translatableFields(p).find((field) => field.field === "text"),
    ).toMatchObject({ templated: true, units: ["cleaner", "stains"] });
    const fr = (text: string): TranslationFile => ({
      name: "fr.translations.json",
      locale: "fr",
      translations: {
        "@metadata": { name: "S" },
        claim: {
          prompt: "Marquez ce qui vous plaît.",
          text,
          "markers.like.label": "J'aime",
        },
      },
    });
    // A translator may move a unit and change its wording.
    expect(
      findings(p, [
        fr("[Les taches](#stains) partent avec [notre nettoyant](#cleaner)."),
      ]),
    ).toEqual([]);
    const changed = fr(
      "[Notre nettoyant](#cleaner) enlève [les taches](#stain).",
    );
    expect(findings(p, [changed])).toEqual([
      {
        path: 'translations["fr"]["claim"]["text"]',
        level: "low",
        reasons: [
          'fr translation of "text" in translation file fr.translations.json must keep the same highlight units as the source text of textHighlight "claim": it lacks the unit "stains"; it adds the unit "stain"',
        ],
      },
    ]);
    expect(translationReport(p, [changed]).locales.fr).toMatchObject({
      complete: false,
      mismatched: [
        {
          element: "claim",
          field: "text",
          expected: [],
          actual: [],
          units: { missing: ["stains"], extra: ["stain"] },
        },
      ],
    });
  });

  it("reports file problems against the file", async () => {
    const it: TranslationFile = {
      name: "it.translations.json",
      locale: "it",
      source: "de",
      translations: {
        ghost: { prompt: "?" },
        age: { prompt: "Età?", label: "x" },
      },
    };
    expect(
      findings(await p(), [it]).map((f) => [f.path, f.level, ...f.reasons]),
    ).toEqual([
      [
        'translations["it"]["age"]["prompt"]',
        "low",
        'it translation of "prompt" in translation file it.translations.json must keep the same references as the source text of number "age": expected ${session.device.type}; found none',
      ],
      [
        "program[0]",
        "medium",
        "missing it translation for 1 of 1 human-readable field of metadata: name",
      ],
      [
        'translations["it"]',
        "medium",
        'translation file it.translations.json was translated from "de" but the source locale (metadata.locale) is "en"',
      ],
      [
        'translations["it"]["age"]["label"]',
        "medium",
        'orphaned it translation in translation file it.translations.json: "label" is not a human-readable field of number "age". Translatable fields: prompt',
      ],
      [
        'translations["it"]["ghost"]["prompt"]',
        "medium",
        'orphaned it translation in translation file it.translations.json: there is no element "ghost"',
      ],
    ]);
  });

  it("validates translation files", () => {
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

describe("what is not offered to translators", () => {
  it("offers an outcome's message but not its reporting label or any annotation", async () => {
    const p = await program(`metadata {
  name = "S"
  locale = "en"
  annotations = { "acme/theme" = "light" }
}
outcome "ineligible" {
  disposition = "screenOut"
  label       = "Not eligible"
  message     = "This study is not for you."
  annotations = { "acme/report" = "Not eligible" }
}
display "welcome" {
  content = "Welcome."
  annotations = { "osl/widget" = "banner", "acme/note" = "Hello" }
}
`);
    expect(translatableFields(p).map((f) => `${f.element}:${f.field}`)).toEqual(
      ["@metadata:name", "ineligible:message", "welcome:content"],
    );
    const file: TranslationFile = {
      name: "fr.translations.json",
      locale: "fr",
      translations: {
        "@metadata": { name: "S" },
        ineligible: {
          label: "Non éligible",
          message: "Cette étude ne vous concerne pas.",
        },
        welcome: {
          content: "Bienvenue.",
          "annotations.acme/note": "Bonjour",
        },
      },
    };
    expect(findings(p, [file])).toEqual([
      {
        path: 'translations["fr"]["ineligible"]["label"]',
        level: "medium",
        reasons: [
          'orphaned fr translation in translation file fr.translations.json: "label" is not a human-readable field of outcome "ineligible". Translatable fields: message',
        ],
      },
      {
        path: 'translations["fr"]["welcome"]["annotations.acme/note"]',
        level: "medium",
        reasons: [
          'orphaned fr translation in translation file fr.translations.json: "annotations.acme/note" is not a human-readable field of display "welcome". Translatable fields: content',
        ],
      },
    ]);
    // Localizing translates the message and changes neither the label nor any annotation.
    const fr = localizeProgram(p, "fr", [file]);
    expect(fr[1]).toEqual({
      ...p[1],
      message: "Cette étude ne vous concerne pas.",
    });
    expect(fr[2]).toEqual({ ...p[2], content: "Bienvenue." });
  });

  it("warns about an element translated in part, naming the fields it lacks", async () => {
    const p = await program(example);
    const partial: TranslationFile = {
      ...german(),
      translations: {
        ...german().translations,
        frequency: { prompt: "Wie oft?" },
      },
    };
    expect(findings(p, [partial])).toEqual([
      {
        path: "program[2]",
        level: "medium",
        reasons: [
          'missing de translation for 3 of 4 human-readable fields of radio "frequency": choices.weekly.label, choices.monthly.label, choices.rarely.label',
        ],
      },
    ]);
    expect(translationReport(p, [partial]).locales.de).toMatchObject({
      translated: 8,
      complete: false,
    });
  });
});
