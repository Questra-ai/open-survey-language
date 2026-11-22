# Translations in the tooling

The language rules for translations (source and target locales, fallback,
human-readable fields, field keys, the file format and its diagnostics) are in
the [specification](../spec/language.md#translations). This page describes how
the tooling implements them. See [translations.osl](../examples/translations.osl)
and its French and German files for a complete survey.

## How fields are found

A field is translatable when its schema uses `ContentSchema` or
`DisplayTextSchema` (`shared/content.ts`, `shared/translations.ts`). The list
is never kept by hand: `translatableFields(program)` walks the same dynamic
field inventory the verifier uses and returns, for each field,
`{ element, kind, field, text, templated, resourcePath, path }`. A literal
choice, item, attribute or level written inside a list expression is found by
parsing the expression (`choice-literals.ts`), and its label is replaced in
place when the survey is localized, so the expression stays parseable.

## API

Exported from `@questra-ai/osl/core`:

```ts
const index = createTranslationIndex(program, files); // files: TranslationFile[]

index.resolve("frequency", "choices.weekly.label", "fr-CA");
// { text: "Chaque semaine", requested: "fr-CA", locale: "fr",
//   origin: "file", file: "survey.fr.translations.json", fallback: true }

index.report().locales.de;
// { locale, total, translated, inherited,
//   missing: [{ element, kind, field, text, path }],
//   orphaned: [{ element, field, reason, origin, file? }],
//   mismatched: [{ element, field, expected, actual, units?, origin, file? }],
//   complete }

index.localize("de"); // a copy of the program with every field in German
```

- `parseTranslationFile(jsonOrValue, name?)` returns `{ file?, errors }`.
- `translatableFields(program)` lists the fields as above.
- `localizedText`, `translationReport`, `localizeProgram` and
  `extractTranslationFile` are one-call forms of the index methods;
  `serializeTranslationFile` writes the canonical JSON.

`resolve` returns `undefined` only when no such field exists. `origin` is
`file` or `source`; `fallback` is true when the text is not in the requested
locale. `localize` changes only human-readable fields; names, values,
expressions and annotations are untouched. A mismatched highlight passage lists
its unit keys as `units: { missing, extra }`. These are pure functions: they do
not read files, evaluate expressions or render.

The verifier checks the translation files it is given:
`verifyProgram(program, { translations })`. Findings about a file name the file
and carry no source range, because the file is not part of the `.osl` source.

## CLI

```sh
osl-verify survey.osl --translations survey.de.translations.json
osl-verify --json survey.osl                      # includes a per-locale report
osl-verify --print program survey.osl             # normalized program (JSON)
osl-verify --print hcl survey.osl --translations survey.de.translations.json
```

`--translations` may be repeated; files apply in order. With `--json`, each
report gains a `translations` member (the per-locale report) when the survey
has translations. `--print program` and `--print hcl` write the compiled
survey to standard output and diagnostics to standard error; they take
exactly one survey. Translation warnings do not change the exit code; a host
that must block launch on incomplete locales reads the per-locale report. An
unreadable or malformed translation file, or one whose format major version is
not supported, is exit code 2.
