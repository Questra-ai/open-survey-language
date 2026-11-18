# Translations

An OSL definition is authored in one **source locale**. Translations supply the
same human-readable text in each **target locale**, either inline next to the
element or in a separate translation file. A host resolves them when it renders,
so respondent payloads arrive already localized.

```hcl
metadata {
  name    = "Local activities"
  locale  = "en"            # source locale
  locales = ["fr", "de"]    # target locales
}

oneOf "frequency" {
  prompt = "How often do you take part in local activities?"
  choices = [
    { value = "weekly", label = "Every week" },
    { value = "rarely", label = "Rarely" }
  ]
  translations = {
    fr = {
      prompt                 = "À quelle fréquence participez-vous à des activités locales ?"
      "choices.weekly.label" = "Chaque semaine"
      "choices.rarely.label" = "Rarement"
    }
  }
}
```

See [translations.osl](../examples/translations.osl) and its German
[translation file](../examples/translations.de.translations.json) for a complete
two-locale survey.

## Source and target locales

- `metadata.locale` is the **source locale**: the language of the text authored
  in the element fields. It defaults to `en-US`, as before.
- `metadata.locales` is the optional list of **target locales**: the other
  locales the survey is offered in. Each entry is a BCP 47-shaped tag (`fr`,
  `fr-CA`, `zh-Hant`). The list MUST NOT contain the source locale or repeat a
  tag; both are `schema` errors.

Tags are compared exactly as written; OSL does not canonicalize case. A survey
without `locales` has no target locales and needs no translations.

**Fallback.** Text for a requested locale resolves in this order: that locale,
then each parent obtained by removing the last subtag (`fr-CA` → `fr`), then the
source text. A parent locale does not have to be listed in `locales`: with
`locales = ["fr-CA"]`, translations under `fr` serve `fr-CA` and count as
translated for it.

## Human-readable fields

A field is translatable exactly when its schema marks it as human-readable:

- **content**: templated text that can pipe values with `${...}` (prompts,
  instructions, labels, messages, display content);
- **text**: plain display text without piping (`metadata.name`, matrix
  `answer.prefix` and `answer.suffix`).

The list is derived from the schemas, not maintained by hand. The generated
[dynamic-field inventory](../spec/dynamic-fields.json) lists every `content` and
`text` field of every element type, and `translatableFields(program)` returns
the concrete fields of a program. Fields with empty source text are not
translatable. Identifiers, choice values, codes, expressions and annotations
are never translated.

| Element types                                                    | Human-readable fields                                                                                                                                                                  |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `metadata`                                                       | `name`                                                                                                                                                                                 |
| Every respondent input                                           | `prompt`, `instructions`, `validation.<n>.message`, `noAnswer.label`                                                                                                                   |
| `oneOf`, `manyOf`, `orderOf`, `receive`, `compute`, `choiceList` | per choice: `choices.<value>.label`, `.groupLabel`, `.otherSpecify.prompt`, `.terminate.message`                                                                                       |
| `matrix`                                                         | per row and column: `rows.<value>.label`, `cols.<value>.label` (and the other choice fields), `endLabels.row.left/right`, `endLabels.col.top/bottom`, `answer.prefix`, `answer.suffix` |
| `cardSort`                                                       | `cards.<value>.label`, `categories.<value>.label` (and the other choice fields), `unassignedLabel`                                                                                     |
| `maxdiffPick`                                                    | `leftLabel`, `rightLabel`, `anchor.label`                                                                                                                                              |
| `conjointPick`                                                   | `noneLabel`, `dualChoice.question`                                                                                                                                                     |
| `textHighlight`                                                  | `tokens.text`, `tokens.<value>.label`, `markers.<value>.label`                                                                                                                         |
| `present`                                                        | `content`                                                                                                                                                                              |
| `terminate`                                                      | `message`                                                                                                                                                                              |
| `terminationReason`                                              | `label`                                                                                                                                                                                |
| `sample`                                                         | `items.<value>.label`                                                                                                                                                                  |
| `cross`                                                          | `attributes.<name>.label`, `attributes.<name>.levels.<value>.label`                                                                                                                    |

`page`, `group`, `forEach`, `goto`, `quota`, `table` and `function` have no
human-readable fields today.

### Field keys

A **field key** addresses one human-readable field of one element. It is the
field's path inside the element, with list items addressed by identity instead
of position:

- a choice, row, column, card, category, marker, item or level by its `value`:
  `choices.weekly.label`, `cols.1.label`, `choices.true.label`;
- a cross attribute by its `name`: `attributes.price.levels.10.label`;
- any other list item by its zero-based index: `validation.0.message`.

The key of a literal choice list is written as the author wrote the list
(`choices.<value>.label`). Choices that come from a `choiceList` are translated
on the `choiceList`, not on each question that uses it. A value is written as
its string form, so `1` and `"1"` produce the same key; if two fields of one
element would share a key, the verifier reports the element (`low`) and the
fields are not translatable until the values differ.

## Inline translations

Every element accepts an optional `translations` attribute: an object keyed by
target locale, whose value maps field keys to translated text.

```hcl
manyOf "activities" {
  prompt  = "You said ${frequency.selected.label}. Which activities have you tried?"
  choices = [
    { value = "walking", label = "Walking" },
    { value = "none", label = "None of these", exclusive = true }
  ]
  translations = {
    fr = {
      prompt = "Vous avez répondu ${frequency.selected.label}. Quelles activités avez-vous essayées ?"
      choices = {
        walking = { label = "Marche" }
        none    = { label = "Aucune de ces activités" }
      }
    }
  }
}
```

Nested objects are equivalent to dotted keys: `choices = { walking = { label =
"Marche" } }` and `"choices.walking.label" = "Marche"` are the same entry.
The normalized resource stores the flat form, with locales and field keys in
code-unit order:

```json
{
  "kind": "manyOf",
  "name": "activities",
  "translations": {
    "fr": {
      "choices.none.label": "Aucune de ces activités",
      "choices.walking.label": "Marche",
      "prompt": "Vous avez répondu ${frequency.selected.label}. Quelles activités avez-vous essayées ?"
    }
  }
}
```

The serializer writes the flat form, so HCL → IR → HCL → IR is stable.
Translated text is content: Markdown with `${...}` references. Its references,
its [markup](../spec/language.md#content-markup) and the
[files](../spec/language.md#files) it names are checked like any other content.

## Translation files

A translation file is a JSON document for **one target locale**, keyed by
element and then by field key. Its name ends in `.translations.json`, for example
`survey.de.translations.json`.

```json
{
  "format": "osl-translations/0",
  "locale": "de",
  "source": "en",
  "translations": {
    "@metadata": { "name": "Aktivitäten vor Ort" },
    "frequency": {
      "prompt": "Wie oft nehmen Sie an Aktivitäten vor Ort teil?",
      "choices.weekly.label": "Jede Woche",
      "choices": { "rarely": { "label": "Selten" } }
    }
  }
}
```

| Member         | Required | Meaning                                                                                             |
| -------------- | -------- | --------------------------------------------------------------------------------------------------- |
| `format`       | yes      | Exactly `osl-translations/0`: the tag and the format's major version. See [versioning](#versioning) |
| `locale`       | yes      | The target locale this file supplies                                                                |
| `source`       | no       | The source locale the text was translated from; a mismatch with `metadata.locale` is a warning      |
| `translations` | yes      | Object of element key → field key → translated text; nested objects are equivalent to dotted keys   |

An **element key** is the element's name. Names are unique across a definition,
including inside groups and loops, so no path is needed. The anonymous metadata
block uses the element key `@metadata`. A reader ignores members it does not
recognise, at the top level of the file.

### Versioning

`format` ends in the major version of the translation file format, a bare
non-negative integer: `osl-translations/0`. That is all an author or an export
tool writes. There is no minor version, patch version or draft suffix:
`osl-translations/0.2`, `osl-translations/0.0` and `osl-translations/v0` are
malformed.

Major version `0` is the pre-release major. While OSL is a working draft, a
revision MAY still change the format incompatibly without a new number. From
major version `1`, every change within a major version is additive and optional,
and only a breaking change increments it.

Readers follow the same rules in major version `0` as they will from `1`:

- A reader MUST accept every file of a major version it supports, whichever
  optional members the file uses and whichever revision of the tooling wrote it.
- A reader MUST ignore members it does not recognise and MUST treat an absent
  optional member as absent. It MUST NOT reject a file for using a member added
  later within the same major version; it MAY warn.
- A writer MUST NOT rely on a reader understanding an optional member.
- A reader that does not support the stated major version rejects the file as
  unsupported (`osl-verify` exit code 2) and MUST NOT guess at its meaning.

Entries for an element or field the definition does not have are not unknown
members: they are orphaned entries and are reported as warnings.

The complete schema is [translation-file.json](../spec/schemas/translation-file.json).

### Precedence

Inline translations and any number of files combine into one catalog:

1. inline translations apply first;
2. translation files apply in the order given, each overriding earlier entries
   for the same locale, element and field key.

So **a translation file takes precedence over inline text, and a later file over
an earlier one**. A file is the output of a translation round and can be
replaced without editing the definition. Entries with empty text are ignored.

## Interpolated text

Translated text MUST keep the same typed references as its source: the set of
`${...}` references in the translation must equal the set in the source text.
References are compared as expressions, so spacing does not matter; order and
repetition do not matter either. A translation that adds, drops or changes a
reference is a `low` (error) finding, because it would change what is piped.
Plain display text (`metadata.name`) has no references, so its translation must
have none.

A slot that is exactly a [`file("name")`](../spec/language.md#files) call is not
compared, so a locale can show its own file:

```hcl
present "welcome" {
  content = "![Our logo](${file("logo.png")}) Welcome, ${firstName.value}."
  translations = {
    fr = { content = "![Notre logo](${file("logo-fr.png")}) Bienvenue, ${firstName.value}." }
  }
}
```

`${firstName.value}` must appear in both; the two `file()` slots need not match.
A file named in a translation, inline or in a translation file, is enumerated
and checked like any other file reference, and `referencedFiles` lists it.

Because the references are the same expressions, they have the same types as in
the source; inline translated text is additionally scope- and type-checked like
any content field.

## Verifier diagnostics

The verifier checks the program's inline translations together with any
translation files it is given (`verifyProgram(program, { translations })`,
`osl-verify --translations`).

| Condition                                                                 | Level              | Located at                                        |
| ------------------------------------------------------------------------- | ------------------ | ------------------------------------------------- |
| **Missing**: a target locale lacks a translation for fields of an element | `medium` (warning) | the element's `translations` (or the element)     |
| **Orphaned**: an entry names no element, or no human-readable field of it | `medium` (warning) | the inline entry, or the translation file by name |
| **Mismatched references**                                                 | `low` (error)      | the inline entry, or the translation file by name |
| Translations for a locale that `locales` does not account for             | `medium` (warning) | the inline locale, or the translation file        |
| Translations for the source locale                                        | `medium` (warning) | the inline locale, or the translation file        |
| A file's `source` differs from `metadata.locale`                          | `medium` (warning) | the translation file                              |
| Two fields of an element share a field key                                | `low` (error)      | the element                                       |

Missing translations are reported once per element and target locale, naming the
fields. They are warnings: a definition under translation still verifies, and the
CLI exits 0. A host that must block launch on incomplete locales uses the
per-locale report below rather than the exit code. Without `locales` and without
any translations, no translation diagnostic is ever produced.

Entries from a file are not part of the `.osl` source, so their findings carry
the file's name and no source range.

## API

Exported from `@questra-ai/osl-core` (and `@questra-ai/osl/core`):

```ts
const index = createTranslationIndex(program, files); // files: TranslationFile[]

index.resolve("frequency", "choices.weekly.label", "fr-CA");
// { text: "Chaque semaine", requested: "fr-CA", locale: "fr",
//   origin: "inline", fallback: true }

index.report().locales.de;
// { locale, declared, total, translated, inherited,
//   missing: [{ element, kind, field, text, path }],
//   orphaned: [{ element, field, reason, origin, file? }],
//   mismatched: [{ element, field, expected, actual, origin, file? }],
//   complete }

index.localize("de"); // a copy of the program with every field in German
index.merge(); // a copy of the program carrying all translations inline
```

- `parseTranslationFile(jsonOrValue, name?)` returns `{ file?, errors }`.
- `translatableFields(program)` lists `{ element, kind, field, text, templated,
resourcePath, path }`.
- `localizedText`, `translationReport`, `localizeProgram`, `mergeTranslations`
  and `extractTranslationFile` are one-call forms of the index methods;
  `serializeTranslationFile` writes the canonical JSON.

`resolve` returns `undefined` only when no such field exists. `origin` is
`inline`, `file` or `source`; `fallback` is true when the text is not in the
requested locale. `localize` changes only human-readable fields; identities,
values, expressions and annotations are untouched. These are pure functions: they
do not read files, evaluate expressions or render.

## CLI

```sh
osl-verify survey.osl --translations survey.de.translations.json
osl-verify --json survey.osl                      # includes a per-locale report
osl-verify --print program survey.osl             # normalized program (JSON)
osl-verify --print hcl survey.osl --translations survey.de.translations.json
```

`--translations` may be repeated; files apply in order. With `--json`, each
report gains a `translations` member (the per-locale report) when the definition
declares target locales or has translations. `--print program` and `--print hcl`
write the compiled definition to standard output, with the given files merged
inline, and send diagnostics to standard error; they take exactly one
definition. An unreadable or malformed translation file is exit code 2.

## Compatibility

The translation file format tag is `osl-translations/0`; see [versioning](#versioning).

Additive. `metadata.locale` keeps its meaning and default. Existing definitions
gain no diagnostics. `locales`, `translations` and translation files are new.
