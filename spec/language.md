# Shared language machinery

[Specification overview](README.md) · [Element reference](README.md#supported-element-types) · [Survey examples](examples.md)

This page defines the rules shared by OSL elements (called resources in the schema and tooling). Individual element pages define their inputs, outputs and additional constraints.

## Text and normalized representation

The sole document extension is `.osl`. The syntax is HCL2: resource blocks,
`key = value` attributes, quoted strings and heredocs, lists, object maps, numbers,
booleans, null, and `#`, `//` or block comments. Attributes obey HCL newline rules.
The pinned HCL parser supplies syntax diagnostics; the OSL mapping then constructs
an ordered program array. HCL acceptance alone does not imply OSL validity.

`metadata { ... }` is anonymous. Other resource declarations have one quoted name,
for example `number "age" { ... }`. Names MUST start with an ASCII letter,
contain only letters/digits/underscores, and be at most 64 characters. Examples use
lower camel case resource identifiers. Resource names and choice values are
stable identities; display labels are not identities.
The verifier checks duplicate names in composition scopes. Each normalized resource
has a `kind` discriminator; named resources also have `name`. The serializer emits
canonical HCL rather than preserving comments or original formatting.

Each resource's `fromHcl` mapping specifies its surface syntax. Notably, `choice`,
`cell` blocks are nested syntax, not extra top-level
resource kinds. `group` and `forEach` contain resource
bodies. Normalized `kind`, `name` and `body` fields are supplied by block structure,
not authored as ordinary attributes (metadata has its own authored `name`).
See [all-resources.osl](../examples/all-resources.osl) for every resource kind and
[research.osl](../examples/research.osl) for a MaxDiff, a conjoint and a text
highlighter.

## Resources, types and answers

The [typed inputs](#typed-inputs-and-validation) collect text, numbers, dates and
times, alone or as lists. Selection resources retain typed choice values and labels. Multi-selection and ranking produce arrays;
each [grid](#grids) element says what its cells hold. A `maxdiff` answer is the
items picked as most and least, each `{ value, label }`; a `conjoint` answer is
the chosen profile; neither is an alias of single selection. A `textHighlight`
answer maps each unit's key to the marker applied; a `recording` answer is
`{ id, seconds }`, a reference the host resolves and the length.
Input configuration, exclusive/other-specify choices, selection order,
randomization and annotations are defined in the nested schemas.
These authoring contracts do not require this repository to implement respondent UI.

A question's `choices` is a literal list or an expression that produces a list of
choices, such as `brands.choices`, `Q1.selected` or
`concat(Q7.shown, [{ value = 97, label = "None of them" }])`; the
[choices](elements/radio.md#choices) rules are shared by `radio`, `checkbox` and
`rank`. Choice values must satisfy their source and answer schemas. Ordering keeps
locked entries in place and orders each group by its own `order`.
`var` binds a value worked out by an expression; `param` declares a value supplied
from outside. A [`custom`](elements/custom.md) element stands for something
no other element describes: a component the host renders, whose outputs are declared
as JSON Schema and read by name. Tables hold reference data, optionally with declared, typed columns. A survey refers to a stored file by name with
[`file("name")`](#files); there is no asset element. Content is Markdown with
`${...}` piping; pipe references and [content markup](#content-markup) are checked.

## Expressions and references

An expression is written where a field takes one (`when`, `expression`,
`choices`, a `validation` rule) and inside every `${...}` slot of content. HCL
interpolation wrappers are normalized by the mapping. An expression is made of
literals, element references and their members, arithmetic, comparison and
logical operators, conditional expressions, lists and objects, indexing, calls
to the functions of the [expression reference](expressions.md), splats and
list/object comprehensions. Nothing else is in scope: a name that is not an
element, a comprehension variable, a function or `session` is an undeclared identifier,
and the verifier rejects unsupported syntax, unknown functions and invalid member
use. The [expression reference](expressions.md) defines every function's
signature, every member's meaning and the session fields.

A function is called with the number of arguments its signature gives; a call
with fewer or more is a `low` finding. An argument the signature writes as
keywords, such as the `"and" | "or"` of `formatList` and the unit of
`dateDiff`, is one of those keywords written literally; anything else is a `low`
finding. The functions that take a regular expression (`regex`, `regexall` and
`replace`) read it in the [portable pattern subset](#patterns), and a literal
pattern outside the subset is a `low` finding; unlike a `pattern` field, these
functions look for a match anywhere in their text.

`concat` is the only function that joins lists, and its result keeps the type of
its items, so `choices = concat(brands.choices, [ … ])` is a list of choices.
`join(items, separator)` joins values mechanically, for a code passed elsewhere.
A list a respondent reads is written with `formatList(items, "and")` or
`formatList(items, "or")`: the host writes it by the standard rules of the
language the respondent is taking the survey in, conjunction included, so
"Acme, Bolt and Cask" reads "Acme, Bolt et Cask" in French. No translatable
wording sits inside a `${...}` slot, so a translation's slots still match its
source and a translator never edits one.

`shuffle`, and `order = "shuffle"` on a question, are stable per respondent: the
same respondent gets the same order for the whole of their session, so going
back a page does not reshuffle, and the order recorded is the order shown. The
[choices](elements/radio.md#choices) rules define each `order`: `shuffle`,
`alphabetical` (by the labels the respondent reads), `rotate` (the written order
from a starting entry chosen per respondent, wrapping around) and `flip` (the
written order or its reverse, chosen per respondent).

Dates are ISO 8601 text without a time zone, as a `date` answer holds them.
`today()` is the current date at day precision (`2024-05-31`), dates compare
directly, and `dateDiff(a, b, unit)` counts whole `years`, `months` or `days`
from `a` to `b`.

`session` holds exactly five fields: `session.device.type` (`desktop`, `tablet`
or `mobile`), `session.device.os` and `session.device.browser` (the operating
system and browser families), `session.locale` (the language the respondent is
taking the survey in) and `session.elapsedSeconds` (the time since the
respondent started, measured by the host and including time away from the
screen). Reading anything else from `session`, or `session` or
`session.device` as a whole, is a `low` finding. Each host says which fields it
can honour.

An answer is always read through `.value`. An element's name on its own is the
element, not its answer, and a function never takes an element in place of one:
`Q1 == 1`, `contains(Q2, 3)` and `length(Q2)` are `low` findings that say to write
`Q1.value`, `Q2.value`. The same holds for a `var` and a `param`, and for an element
read through a loop pass (`pass.rating.value`, not `pass.rating`). An element with no
value, such as a `custom`, is read only through its members. A name on its own is
written in three places only, where it means the element itself: a `forEach`'s name
is the list of its passes; a `table`'s name is the first argument of `lookup`,
`lookupRow`, `lookupRows`, `column` and `rows`; and an `outcome`'s name is the
`outcome` of a choice's inline `terminate` written in a list expression. A field
that names an element, such as `terminate.outcome`, `skip.to` or `assign.design`, is
a reference, not an expression ([Composition and control](#composition-and-control)).

`.value`, `.presented` and `.answered` have distinct capabilities determined by kind.
Selection members preserve scalar versus array shapes. Array property broadcasting
is not implicit: use comprehensions to extract fields. A [`forEach`](elements/forEach.md)'s
name is the list of its passes; a pass has `item`, `index` and the body's elements,
each with all its members. Inside the body, `<loop>.item` and `<loop>.index` are the
current pass and siblings are referenced by name; anywhere else a pass is read by index
(`<loop>[0].rating.value`) or with a `for` over the list, and body names do not
escape. An index that can fall outside the list, and inside the body a read of a pass
that may come later, are errors unless guarded.

Ordinary references follow resource scope and execution order. Hidden/data resources
have the dependency ordering and allowed forward references implemented in
`order-hidden-resources.ts` and verifier scope rules. Dependencies, unavailable values, incompatible access,
undefined references and type/arity mismatches are checked where statically decidable.

## Files

A survey never holds a file's bytes and never says where they are stored. It
names a file with the global function `file(name)`, and the host that runs the
survey maps the name to the bytes it stores for that survey.

```hcl
display "welcome" {
  content = "![Our logo](${file("logo.png").url}) Welcome. Read the [terms](${file("terms.pdf").url})."
}
display "passage" {
  content = "${file("passage.txt").text}"
}
table "segments" {
  from = file("segments.csv")
}
```

- `file()` takes exactly one argument, a string literal.
- `file("name")` is a file, and a member says what is wanted from it:

  | Form                        | Gives                                    |
  | --------------------------- | ---------------------------------------- |
  | `file("logo.png").url`      | A URL the host supplies, possibly signed |
  | `file("terms.txt").text`    | The file's contents as text              |
  | `file("regions.json").json` | The file's contents parsed into values   |

  `.url` is for images, video, audio and links in content and for passing a file
  to a component; `.text` pipes a passage kept in a file; `.json` reads
  reference data or settings. A host sets a size limit for reading contents and
  may refuse a content read as a platform diagnostic.

- A bare `file("name")` is written only as [`table.from`](elements/table.md),
  with a fixed name. There the host reads the file's bytes; the normalized
  resource stores the name. The host, not the language, validates the file's
  type and contents. A bare `file(…)` in content or in any other expression is a
  `low` finding that says to add a member.
- A name is 1 to 255 characters and contains no `\` and no control character.
  A name MAY be a path: segments separated by `/`, as in
  `file("images/logo.png")`. Every segment MUST be non-empty and MUST NOT be
  `.` or `..`, so a name never starts or ends with `/` and never climbs out of
  the survey's files. Names are compared exactly, as whole strings: the
  language attaches no meaning to a folder beyond its place in the name.

**Every file name is known statically.** A host can therefore list the files a
survey needs, and refuse to run a survey whose file is missing, before any
respondent arrives. To that end the string literal may contain `${...}` slots
only where the compiler can enumerate them: a slot MUST be `<loop>.item.value`
or `<loop>.item.label` of an enclosing `forEach`
whose `over` expands to a finite static list (a literal list, a `choiceList`,
the choices, rows or columns of a declared element, a selection from them, or
a comprehension or conditional over those). The call then denotes one file per
item, or per combination of items when it uses the items of nested loops.

```hcl
choiceList "brands" {
  choices = [{ value = "acme", label = "Acme" }, { value = "zenith", label = "Zenith" }]
}
forEach "eachBrand" {
  over = brands.choices
  display "pack" {
    # pack-acme.png and pack-zenith.png
    content = "![${eachBrand.item.label}](${file("pack-${eachBrand.item.value}.png").url})"
  }
}
```

Any other argument is a `low` finding: a missing or extra argument, an argument
that is not a string literal (an answer, a received value, a computation), a slot
that is not such an item member, a loop whose source is not finite and
static (for example one that depends on a received value, or the tasks of an
`assign`), a label that is itself templated, or a resulting name that
breaks the name rule. A lookup into an inline `table` is not enumerated.

A conforming compiler exposes the list: the core's `referencedFiles(program,
translationFiles)` returns every referenced name, whichever member reads it,
with the path of the field it came from — content fields (a highlight passage
among them), expressions, translation files and `table.from` — together with
the findings above.
A file that is referenced but absent is a host condition, not a language
finding: the language does not know which files exist.

## Content markup

A content field (a prompt, instructions, a label, a message, `display.content`
and every other field the [dynamic-field inventory](dynamic-fields.json) lists
with kind `content`, including its translations) holds
[CommonMark](https://spec.commonmark.org/) with `${...}` slots. Content carries
meaning and discrete formatting; layout belongs to whatever renders the survey.

Raw HTML is not part of content, with three exceptions for what Markdown cannot
express:

| Allowed                    | Meaning                                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `<u>…</u>`                 | Underline. No attributes.                                                                                     |
| `<br>`                     | Line break (`<br/>` is accepted). No attributes.                                                              |
| `<span style="…">…</span>` | Text colour. Exactly one attribute, a quoted `style` holding only `color` and `background-color` declarations |

Any other HTML tag, any other attribute, any other style property, an HTML
comment, a declaration or a processing instruction is a `low` finding. A `<u>` or
`<span>` MUST be closed and properly nested. A style value is a plain colour
(`red`, `#c00`, `rgb(200, 0, 0)`): letters, digits and `# ( ) , . % / -` only. A
tag MUST NOT contain a `${...}` slot. Extensions to CommonMark, such as tables,
are not part of content.

The check skips `${...}` slots and `%{...}` directives, fenced code blocks and
code spans, backslash-escaped `<`, and autolinks (`<https://example.com>`). A `<`
that does not begin a tag (`3 < 5`) is text. A tag inside an indented code block
is still reported; use a fenced block.

The image form, `![alternative text](url)`, means "embed this file here",
whatever the file's type: an image, a video or an audio clip. The alternative
text belongs to the placement, not to the file. A link, `[text](url)`, offers
the file or page without embedding it.

```hcl
prompt = "Watch the clip, then answer.\n\n![A person opening the box](${file("unboxing.mp4").url})"
```

This specification does not include a Markdown renderer; producing what the
respondent sees is the host's job. Informatively, a host that renders HTML maps
content as CommonMark does, with these points fixed by this section:

| Content                                  | HTML                                                                                |
| ---------------------------------------- | ----------------------------------------------------------------------------------- |
| Paragraphs, separated by a blank line    | `<p>`                                                                               |
| `**strong**`, `*emphasis*`, `` `code` `` | `<strong>`, `<em>`, `<code>`                                                        |
| Headings, lists, block quotes, `---`     | `<h1>`–`<h6>`, `<ul>`/`<ol>`/`<li>`, `<blockquote>`, `<hr>`                         |
| Fenced or indented code block            | `<pre><code>`                                                                       |
| `[text](url)`, `<https://example.com>`   | `<a href="url">`                                                                    |
| `![alt](url)`                            | The file embedded by its type: `<img src alt>`, or `<video>` / `<audio>` with `src` |
| `<u>`, `<br>`, the restricted `<span>`   | Themselves                                                                          |
| A slot value                             | Text, escaped by the host; a slot never introduces markup                           |

## Composition and control

`page` nests the elements of one screen, `group` orders and conditions nested
resources, and `forEach` repeats a resource body once per item of `over`. Static source/choice/loop expansion
utilities are provided by the core. `when` conditions control resource participation.

A field that names another element is written as its name, never as a quoted
string: `terminate.outcome`, `quota.outcome`, `skip.to` and `assign.design`. Every such name must
resolve; an unknown name is an error. A `skip` jumps forward to a later question,
`display` or `page`, and a skip to a page lands on that page. The elements it passes over are shown only when its `when` is false
(never, when it has no `when`), so every tool derives their visibility the same
way. A skip into, out of or within a `group` whose order is randomized is an error,
because "further on" has no fixed meaning there.

An outcome is never required. Every survey has two built-in outcomes, named after
their dispositions and never declared: a `terminate` with no `outcome` ends with
`screenOut`, and a respondent who finishes the survey without a terminate ends with
`complete`. Declaring an `outcome` named `screenOut` or `complete` is an error. A
declared `outcome` states its `disposition` (`complete`, `screenOut` or `overQuota`)
once, with a reporting `label` that is not translated and the closing `message` the
respondent reads, which is; a `terminate`'s own `message` overrides it for that exit,
and with no message anywhere the host uses its own wording. A `quota` holds named `cell` blocks, each with a `when` and a required `limit`,
counting respondents who complete. With an `outcome`, which must have the
disposition `overQuota`, a respondent who matches a full cell ends with it; without
one, the quota never ends anyone and `<quota>.<cell>.full` can be read to route. A
respondent who matches no cell carries on, uncounted; a study that wants such
respondents removed says so with a `terminate`. Quotas hold counts, never
percentages. Reachability and termination checks report statically detectable
blocked or inconsistent paths.

A research design — the versions of a MaxDiff or a conjoint and the tasks in
each — is data, built before fielding and held in a `table`. The language never
builds one. An [`assign`](elements/assign.md) names that table (`design`) and
gives each respondent one version and its `tasks`; a `forEach` over the tasks
shows one screen per task. A version is always chosen by least fill, and a
version's count rises when a respondent assigned to it completes the survey. The
values in a design must be values the question that shows them declares. Both
rules bind whoever fields the survey; the verifier reads only the survey's own
text and never a design file.

Verification is conservative static analysis, not exhaustive execution of every survey
path, a quota service or proof that every expression evaluates successfully for all
respondents. Dynamic values, stored files, quota state and fielding assignments are
runtime responsibilities. Core confidence findings map to editor severities as described
in [diagnostics](diagnostics.md).

## Shared input behavior and presentation

On respondent inputs, `when` controls participation, `default` initializes an
unanswered draft once, and `disabled` controls editability. A default must match
the input's value type and does not itself submit an answer. Disabling an input
does not hide it, clear its value, mark it answered or bypass validation.
`autoSet` retains its separate conditional skip-and-bind behavior.

The full [input behavior contract](../docs/input-behavior.md) specifies validation,
initialization across retry/resume and host responsibilities. A `param` default
has its own external-binding meaning. These fields are not interchangeable.

There is no widget registry. Configuration fields vary by element type; a field
accepted on one input is not automatically accepted on another. A preferred
control is presentation, written as the `osl/widget` [annotation](#annotations).

## Typed inputs and validation

The typed inputs collect one value whose type is the element:
[`text`](elements/text.md), [`number`](elements/number.md),
[`date`](elements/date.md) and [`time`](elements/time.md), and several unlabelled
answers of one type: [`textList`](elements/textList.md) and
[`numberList`](elements/numberList.md). Besides `prompt`, `instructions`, `when`,
`default`, `disabled`, `autoSet` and `optional`, each accepts:

- `placeholder`: plain text shown in an empty box. It is translatable and is not
  an answer.
- `optOut`: a list of `{ value, label }` entries, such as
  `[{ value = "dk", label = "Don't know" }]`. Ticking one clears the answer,
  skips validation and satisfies a required question; its value is recorded in
  the `optOut` output and `value` stays null. Values are unique, by type and
  value, as choice values are.
- `validation` and `messages`, described below.

Simple limits are plain fields, and each applies only where this table allows.
A field on another element is an unknown attribute.

| Field                                         | `text`, `textList`, `textGrid` | `number`, `numberList`, `numberGrid` | `date`, `time` |
| --------------------------------------------- | ------------------------------ | ------------------------------------ | -------------- |
| `format`, `pattern`, `minLength`, `maxLength` | Yes                            | No                                   | No             |
| `min`, `max`                                  | No                             | Yes                                  | Yes            |
| `integer`                                     | No                             | Yes                                  | No             |
| `validation`, `messages`                      | Yes                            | Yes                                  | Yes            |

On a [grid](#grids) these fields apply to each cell. On the list forms they
apply to each answer. How many answers a list takes is `minEntries` and
`maxEntries`, on `textList` and `numberList` only: `maxEntries` is required and
`minEntries` defaults to 1. On `number`, `numberList` and `numberGrid`, `min`
and `max` are number literals. On `date` and `time` they are the earliest and
latest allowed values, each a literal or an expression. `format` is one of
`email`, `phone` and `url`; a host checks the
answer is well formed by its own rules and cannot ignore the field.

`validation` is a list of rules, each `{ expression, message }` with an optional
`message`. Every element that has `validation` takes this one form. The
expression is boolean and reads the proposed answer through the element's own
name; on a list it reads the whole list. A rule with a message shows it when the
rule fails.

`messages` replaces the wording of a built-in failure: `required` (no answer;
on a list, fewer answers than `minEntries`), `range` (outside `min`/`max`),
`length` (outside `minLength`/`maxLength`) and `format` (failing `format` or
`pattern`). The typed inputs, the choice questions `radio`, `checkbox` and
`rank`, the four [grids](#grids), the research questions `maxdiff`, `conjoint`,
`textHighlight` and `recording`, and `custom` accept it. On `checkbox` and
`rank`, `range` is a number of picks outside their `min`/`max`; on
`textHighlight`, a number of marked units outside its `min`/`max`; on
`recording`, a length outside `minSeconds`/`maxSeconds`; on a grid each
element's page says what `range` covers. A `numberGrid` also takes `sum`, for a
row or column whose cells do not add up to its `rowSum` or `columnSum`. An element accepts only the keys whose
failure can occur on it, and its page lists them; any other key is an error. When a key is left out,
the host uses its own wording. Each message is translatable, as
`messages.required` and so on.

### Patterns

`pattern` is a regular expression the whole answer must match, as if written
`^(?:pattern)$`. It is limited to the subset that every mainstream regular
expression engine reads the same way, so a pattern that verifies behaves the same
on every host:

- literals: any character except `\ ^ $ . | ? * + ( ) [ ] { }`, which are
  written escaped (`\.`); `/` may also be escaped;
- character classes: `.` and bracket classes such as `[a-z0-9]` and `[^,]`. In a
  class, `\`, `[` and `]` are written escaped, and so is `-` unless it is the
  first or last member; `^` may be escaped. Doubled `&&`, `--`, `~~` and `||`
  are not allowed in a class;
- anchors: `^` and `$`;
- groups: `( … )` and `(?: … )`;
- alternation: `|`;
- quantifiers: `*`, `+`, `?`, `{n}`, `{n,}` and `{n,m}`, with counts up to 1000,
  each after something it can repeat.

Anything else is a `low` finding, in particular lookahead and lookbehind,
backreferences, named groups, inline flags, lazy and possessive quantifiers,
shorthand classes such as `\d`, `\w` and `\s` (engines disagree on whether
they match non-ASCII characters; write `[0-9]`), and escapes such as `\b`, `\n`
and `\u0041`. In HCL a backslash inside a quoted string is itself escaped:
`pattern = "[0-9]+\\.[0-9]{2}"`.

## Grids

A grid asks one question across several rows. The element says what each row
holds, so the answer's type follows from it:

| Element                                    | Each row holds                 | Value for a row                     |
| ------------------------------------------ | ------------------------------ | ----------------------------------- |
| [`radioGrid`](elements/radioGrid.md)       | One pick from the columns      | A column value                      |
| [`checkboxGrid`](elements/checkboxGrid.md) | Several picks from the columns | A list of column values             |
| [`numberGrid`](elements/numberGrid.md)     | A number in each cell          | A record of numbers keyed by column |
| [`textGrid`](elements/textGrid.md)         | Text in each cell              | A record of strings keyed by column |

`rows` and `columns` are lists like a question's [choices](elements/radio.md#choices):
a literal list of entries and groups, or an expression. An entry has a `value`
and a `label`, and may be `locked` or shown only `when` a condition holds; a row
may also carry its own `leftLabel` and `rightLabel`, and a `checkboxGrid` column
may be `exclusive`. A column of a `radioGrid` or `checkboxGrid` may carry
`terminate` (`true` or `{ outcome, message }`, both optional, as on a choice): a
respondent who picks that column in any row exits. A row never takes `terminate`. `rowOrder` and `columnOrder` take the same four orders as a
question's `order`. A `numberGrid` or `textGrid` may leave out `columns`, so each
row holds one cell.

Answers are read by row value: `Q3.value["taste"]`, and on the two pick grids
`Q3.selected["taste"].label`. A "Don't know" on a pick grid is a column. A
`numberGrid` or `textGrid` may have one `optOut` for the whole question; ticking
it clears every cell. A card sort is a `radioGrid` or `checkboxGrid` with the
`osl/widget` annotation `cardSort`.

## Annotations

Every element, including `page`, `group`, `forEach` and `metadata`, accepts an
optional `annotations` attribute: presentation data that a host may use to show
the element differently, or ignore. Choices and other syntax inside an element
do not accept it, and annotations are not inherited by nested elements.

```hcl
group "sizing" {
  annotations = {
    "acme/component" = "mannequin"
    "acme/options"   = { zones = ["chest", "waist"] }
  }
}
```

**An annotation never changes what OSL defines**, so a host that ignores it
still runs a valid survey. If the survey's wording would be wrong when a host
ignores a setting, the setting is not presentation and MUST NOT be an
annotation. Annotations are not translated, so nothing a respondent reads
belongs in one.

Keys are non-empty strings, namespaced as `namespace/name` (for example
`acme/component`). A namespace is recommended, not required: a key without one
remains valid and preserved, and the verifier reports it as a `medium` finding.
Every namespace is open except `osl/`, which is reserved for the keys this
specification defines; any other key in it (matched without regard to case) is
a `low` finding located at the key.

| Key             | Value                                           | Meaning                                                             |
| --------------- | ----------------------------------------------- | ------------------------------------------------------------------- |
| `osl/widget`    | A widget name, or `{ name = "…", props = {…} }` | The control a host should use to present the element, if it has one |
| `osl/multiline` | `true`                                          | A paragraph-sized box for a text answer                             |
| `osl/mask`      | A mask name, such as `"phone"`                  | A typing aid; the stored value is the unformatted one               |

Only the key is checked: the verifier never inspects a value. Widget names
(`dropdown`, `slider`, `cardSort`, `card`, `table`) and mask names are
documented best practices, not a closed list.

Values are JSON-compatible literals: string, number, boolean, null, list or
object, nested as needed. They are not expressions and are not interpolated: no
output member exposes them, a bare expression or a string containing an HCL
template sequence (`${...}`, `%{...}`) is rejected, and the escapes `$${` and
`%%{` produce a literal `${` and `%{`. A conforming compiler preserves every
annotation in the normalized resource exactly as authored, emitting object keys
in code-unit order, and the serializer round-trips them.

The [annotations contract](../docs/annotations.md) defines the full rules and
the recommended widget names.

## Translations

`metadata.locale` is the source locale: the language of the text authored in the
element fields. Translations are supplied only in translation files: JSON
documents named `*.translations.json`, one per target locale, keyed by element
name and field key. The target locales are the locales that have any
translation; they are not declared in the definition.

```json
{
  "format": "osl-translations/0",
  "locale": "fr",
  "translations": {
    "frequency": {
      "prompt": "À quelle fréquence ?",
      "choices.weekly.label": "Chaque semaine"
    }
  }
}
```

A field key addresses one human-readable field of the element: a field the
schema marks as content, a highlight passage or plain display text. List items are addressed by
identity (`choices.<value>.label`), not position. A choice in a group is still
addressed by its value; the group's heading is addressed by its key
(`choices.<key>.label`). A choice written literally inside a `choices` expression
is addressed by its value too. Nested objects are equivalent
to dotted keys. A later file takes precedence over an earlier one. Text for a
locale falls back to its parent locales (`fr-CA` → `fr`) and then to the source
text.

Translated text MUST keep the same set of `${...}` references as its source; a
difference is a `low` finding. A slot that is exactly one read of a
[file](#files), such as `${file("logo.png").url}`, is exempt, so a locale can
show its own file; it is still enumerated and checked like any other file
reference. A translated [highlight passage](elements/textHighlight.md) MUST keep
the same set of unit keys as its source; a missing or extra key is a `low`
finding that names it. Translated content obeys the
[content markup](#content-markup) rule. For each target locale the verifier reports
missing translations (`medium`, once per element) and orphaned entries that match
no element or human-readable field (`medium`). The
[translations contract](../docs/translations.md) defines field keys, the file
format, fallback, diagnostics and the localization API.

A survey's order is document order. A [page](elements/page.md) nests the
elements shown together on one screen and sits where its `page` block is
written; a presented element (a question or `display`) written outside any page
is a page of its own, where it is written, and a `forEach` sits where it is
written. Nesting in a page or a group never changes how an element is
referenced: names stay flat. There is no ordering attribute. Routing and quotas
take effect where they are written; the [order contract](../docs/pages.md#order)
defines how groups, loops, `skip` and randomization place their elements.

## Conformance and implementation boundaries

A conforming authoring tool must use these mappings, schemas and verification rules,
and preserve diagnostic source ranges. Both editor adapters use the same service.
Golden tests pin completion, hover and diagnostic behavior; full core tests pin
parsing, serialization, expressions, composition and design constraints. Normalized
IR roundtrips are required for the synthetic examples.

The generated [field catalog](fields.md), [expression reference](expressions.md),
[dynamic-field inventory](dynamic-fields.json) and [diagnostics](diagnostics.md)
connect these rules to the implementation. JSON Schema describes normalized data;
HCL mappings, semantic refinements and verifier rules supply additional constraints.
Some output-member applicability remains unresolved: a member that the
registry does not rule out is not a complete, guaranteed runtime output contract.
Resource-owned output contracts take precedence where provided.
