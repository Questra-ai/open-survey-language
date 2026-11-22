# Translations

An OSL definition is authored in one **source locale**. Translations supply the
same human-readable text in each **target locale**, in a separate translation
file per locale. A host resolves them when it renders, so respondent payloads
arrive already localized.

```hcl
metadata {
  name   = "Local activities"
  locale = "en"            # source locale
}

radio "frequency" {
  prompt = "How often do you take part in local activities?"
  choices = [
    { value = "weekly", label = "Every week" },
    { value = "rarely", label = "Rarely" }
  ]
}
```

```json
{
  "format": "osl-translations/0",
  "locale": "fr",
  "translations": {
    "frequency": {
      "prompt": "À quelle fréquence participez-vous à des activités locales ?",
      "choices.weekly.label": "Chaque semaine",
      "choices.rarely.label": "Rarement"
    }
  }
}
```

See [translations.osl](../examples/translations.osl) and its French and German
translation files ([fr](../examples/translations.fr.translations.json),
[de](../examples/translations.de.translations.json)) for a complete survey.

## Source and target locales

- `metadata.locale` is the **source locale**: the language of the text authored
  in the element fields. It defaults to `en-US`.
- The **target locales** are the locales that have any translation. They are
  not declared: a definition either has a translation for a locale or it does
  not. Each is a BCP 47-shaped tag (`fr`, `fr-CA`, `zh-Hant`).

Tags are compared exactly as written; OSL does not canonicalize case. A survey
with no translation has no target locale and needs no translations.

**Fallback.** Text for a requested locale resolves in this order: that locale,
then each parent obtained by removing the last subtag (`fr-CA` → `fr`), then the
source text. With translations for `fr` and `fr-CA`, the `fr` text serves every
field `fr-CA` does not translate, and counts as translated for it.

## Human-readable fields

A field is translatable exactly when its schema marks it as human-readable:

- **content**: templated text that can pipe values with `${...}` (prompts,
  instructions, labels, messages, display content);
- **text**: plain display text without piping (`metadata.name`, the `prefix`
  and `suffix` of `number` and `numberGrid`).

The list is derived from the schemas, not maintained by hand. The generated
[dynamic-field inventory](../spec/dynamic-fields.json) lists every `content` and
`text` field of every element type, and `translatableFields(program)` returns
the concrete fields of a program. Fields with empty source text are not
translatable. Identifiers, choice values, codes, expressions and
[annotations](annotations.md) are never translated, and neither is an
`outcome`'s `label`, which names the outcome for reporting and is not shown to
respondents.

| Element types                                          | Human-readable fields                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `metadata`                                             | `name`                                                                                                                                                                                                                                                                                             |
| Every respondent input                                 | `prompt`, `instructions`, `validation.<n>.message`                                                                                                                                                                                                                                                 |
| Typed inputs (`text`, `number`, `date`, `time`, lists) | `placeholder`, `messages.<failure>`, per opt-out: `optOut.<value>.label`; on `number`, `prefix` and `suffix`                                                                                                                                                                                       |
| `radio`, `checkbox`, `rank`, `choiceList`              | per choice: `choices.<value>.label`, `.otherSpecify.prompt`, `.terminate.message`; per choice group: `choices.<key>.label`                                                                                                                                                                         |
| `radio`, `checkbox`, `rank`                            | `messages.<failure>`                                                                                                                                                                                                                                                                               |
| `param`, `var`                                         | per choice: `choices.<value>.label`                                                                                                                                                                                                                                                                |
| `radioGrid`, `checkboxGrid`, `numberGrid`, `textGrid`  | per row and column: `rows.<value>.label`, `rows.<value>.leftLabel`, `rows.<value>.rightLabel`, `columns.<value>.label`; per group: `rows.<key>.label`, `columns.<key>.label`; `messages.<failure>`; on `numberGrid` and `textGrid`, `optOut.<value>.label`; on `numberGrid`, `prefix` and `suffix` |
| `radioGrid`, `checkboxGrid`                            | per column: `columns.<value>.terminate.message`                                                                                                                                                                                                                                                    |
| `maxdiff`                                              | `mostLabel`, `leastLabel`, `messages.required`, per item: `items.<value>.label`                                                                                                                                                                                                                    |
| `conjoint`                                             | `noneLabel`, `messages.required`, per attribute: `attributes.<name>.label`, `attributes.<name>.levels.<value>.label`                                                                                                                                                                               |
| `textHighlight`                                        | `text` (keeping its unit keys), `messages.<failure>`, per marker: `markers.<value>.label`                                                                                                                                                                                                          |
| `recording`                                            | `messages.<failure>`, per opt-out: `optOut.<value>.label`                                                                                                                                                                                                                                          |
| `custom`                                               | `prompt`, `instructions`, `validation.<n>.message`, `messages.required` (its `props` are expressions and are not translated)                                                                                                                                                                       |
| `display`                                              | `content`                                                                                                                                                                                                                                                                                          |
| `terminate`                                            | `message`                                                                                                                                                                                                                                                                                          |
| `outcome`                                              | `message` (its `label` is for reporting and is not translated)                                                                                                                                                                                                                                     |

`page`, `group`, `forEach`, `skip`, `quota` and `table` have no human-readable
fields today.

### Field keys

A **field key** addresses one human-readable field of one element. It is the
field's path inside the element, with list items addressed by identity instead
of position:

- a choice, row, column, card, category, marker, item or level by its `value`:
  `choices.weekly.label`, `columns.1.label`, `choices.true.label`. A choice in a
  group is still addressed by its value alone;
- a choice group by its `key`: `choices.domestic.label` is the group's heading;
- a conjoint attribute by its `name`: `attributes.price.levels.10.label`;
- any other list item by its zero-based index: `validation.0.message`.

The key of a literal choice list is written as the author wrote the list
(`choices.<value>.label`). Choices that come from a `choiceList` are translated
on the `choiceList`, not on each question that uses it. A choice or group written
literally inside a `choices` expression, such as the "None of them" in
`concat(Q7.shown, [{ value = 97, label = "None of them" }])`, is addressed by its
value or key the same way (`choices.97.label`), and so is its inline terminate
message (`choices.97.terminate.message`); only text written as a plain string is
translatable there. The same holds for a grid's `rows` and `columns`,
a `maxdiff`'s `items`, and a `conjoint`'s `attributes` and each attribute's
`levels`: a literal written inside such an expression is addressed by the key it
would have in a written-out list (`items.9.label`,
`attributes.price.levels.399.label`). A value is written as
its string form, so `1` and `"1"` produce the same key; if two fields of one
element would share a key, the verifier reports the element (`low`) and the
fields are not translatable until the values differ.

## Translation files

Translations are supplied only in translation files: a definition never holds
translated text. A translation file is a JSON document for **one target
locale**, keyed by element and then by field key. Its name ends in
`.translations.json`, for example `survey.de.translations.json`.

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

Nested objects are equivalent to dotted keys: `"choices": { "walking": { "label":
"Marche" } }` and `"choices.walking.label": "Marche"` are the same entry.
Translated text is content: Markdown with `${...}` references. Its references,
its [markup](../spec/language.md#content-markup) and the
[files](../spec/language.md#files) it names are checked like any other content.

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

Any number of files combine into one catalog. Files apply in the order given,
each overriding earlier entries for the same locale, element and field key, so
**a later file takes precedence over an earlier one**. A file is the output of a
translation round and can be replaced without editing the definition. Entries
with empty text are ignored.

## Interpolated text

Translated text MUST keep the same typed references as its source: the set of
`${...}` references in the translation must equal the set in the source text.
References are compared as expressions, so spacing does not matter; order and
repetition do not matter either. A translation that adds, drops or changes a
reference is a `low` (error) finding, because it would change what is piped.
Plain display text (`metadata.name`) has no references, so its translation must
have none.

A slot that is exactly one read of a [file](../spec/language.md#files), such
as `${file("logo.png").url}`, is not compared, so a locale can show its own
file:

```hcl
display "welcome" {
  content = "![Our logo](${file("logo.png").url}) Welcome, ${firstName.value}."
}
```

```json
{
  "welcome": {
    "content": "![Notre logo](${file(\"logo-fr.png\").url}) Bienvenue, ${firstName.value}."
  }
}
```

`${firstName.value}` must appear in both; the two file slots need not match.
A file named in a translation is enumerated and checked like any other file
reference, and `referencedFiles` lists it.

Because the references are the same expressions, they have the same types as in
the source.

A list piped into text a respondent reads is written with `formatList`, as in
`${formatList([for c in Q1.selected : c.label], "and")}`. Its conjunction is the
keyword `"and"` or `"or"`, not wording: the host writes the list by the rules of
the respondent's language, so the slot is the same in every translation and a
translator never edits it.

A [highlight passage](../spec/elements/textHighlight.md) (the `text` of a
`textHighlight`) writes its units as links, `[tough stains](#stains)`. A
translator keeps the link syntax and may move a unit or change its wording, but
the translation MUST keep the same set of unit keys as the source. A missing or
extra key is a `low` (error) finding that names the unit, reported with the
mismatched references; the report lists it as
`units: { missing, extra }` on the mismatched entry.

## Verifier diagnostics

The verifier checks the translation files it is given
(`verifyProgram(program, { translations })`, `osl-verify --translations`).

| Condition                                                                 | Level              | Located at                   |
| ------------------------------------------------------------------------- | ------------------ | ---------------------------- |
| **Missing**: a target locale lacks a translation for fields of an element | `medium` (warning) | the element                  |
| **Orphaned**: an entry names no element, or no human-readable field of it | `medium` (warning) | the translation file by name |
| **Mismatched references** or highlight unit keys                          | `low` (error)      | the translation file by name |
| A file for the source locale                                              | `medium` (warning) | the translation file         |
| A file's `source` differs from `metadata.locale`                          | `medium` (warning) | the translation file         |
| Two fields of an element share a field key                                | `low` (error)      | the element                  |

A locale translated on some elements and missing on others is reported once per
element and target locale, naming the fields. These are warnings: a definition
under translation still verifies, and the CLI exits 0. A host that must block
launch on incomplete locales uses the per-locale report below rather than the
exit code. Without translations, no translation diagnostic is ever produced.

Entries from a file are not part of the `.osl` source, so their findings carry
the file's name and no source range.

## API

Exported from `@questra-ai/osl-core` (and `@questra-ai/osl/core`):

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
- `translatableFields(program)` lists `{ element, kind, field, text, templated,
resourcePath, path }`.
- `localizedText`, `translationReport`, `localizeProgram` and
  `extractTranslationFile` are one-call forms of the index methods;
  `serializeTranslationFile` writes the canonical JSON.

`resolve` returns `undefined` only when no such field exists. `origin` is
`file` or `source`; `fallback` is true when the text is not in the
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
has translations. `--print program` and `--print hcl` write the compiled
definition to standard output and send diagnostics to standard error; they take
exactly one definition. An unreadable or malformed translation file is exit code 2.
