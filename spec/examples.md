# Survey examples

[Specification overview](README.md) · [Shared language rules](language.md) · [Element reference](README.md#supported-element-types)

These synthetic surveys show how OSL elements work together. Each is a complete
`.osl` file in [`examples/`](../examples/) that verifies with no findings; open
one in an editor with the OSL extension to see its types and hover text, or
run `osl-verify --print program` on it to see the compiled survey. Running a
survey, building a research design and showing questions to respondents are a
host's work.

## Weekend plans

[weekend.osl](../examples/weekend.osl) is the shortest kind of survey: three
independent questions. A `radio` with numeric values, a `checkbox` with string
values, `min` and `max` picks and an exclusive "None of these", and a `radio`
with boolean values. `metadata` names the study and its source locale.

## Screening and carry-forward

[screening.osl](../examples/screening.osl) words the built-in `screenOut`
outcome in `metadata.defaultOutcomes`, so a choice that ends the survey
without a message of its own closes with that wording. It then asks whether
the respondent has tried a local activity and ends the survey for those who
have not: a `terminate` with a declared `outcome` whose disposition is
`screenOut`, and a `message` of its own. The
`checkbox` that follows shows its choices in a random order. The last `radio`
takes its choices from `activities.shown`, filtered to the activities picked,
so it offers only those, in the order the respondent saw them. It needs no
`when`: the checkbox is required and asked of everyone who gets this far, so
every respondent who reaches the `radio` has picked at least one activity.

## Pages and initial values

[pages.osl](../examples/pages.osl) has three pages: a `display` alone on its
page, a `page` holding three questions, and a `text` alone on its page. The
order is the order they are written in, and the questions on the page keep
their own names. On the page, `preference` starts at a `default`, and is
`disabled` for a respondent who has taken the survey before; a default is a
draft, not an answer, so `preference.value` is null until the respondent
submits.

## Every setting of a choice question

[radio-settings.osl](../examples/radio-settings.osl) and
[checkbox-settings.osl](../examples/checkbox-settings.osl) each show one
question with every setting it has: choice groups with their own `order`, a
choice shown only `when` a condition holds, a `locked` choice, a write-in
(`otherSpecify`), a choice that ends the survey under an outcome, a
`validation` rule, `messages`, `default`, `disabled` and `autoSet`; the
radio also has an annotation. The checkbox also bounds its picks and has an exclusive choice;
a later `radio` offers the picks as its choices. See
[radio](elements/radio.md) and [checkbox](elements/checkbox.md).

## Shared and derived choices

[shared-choices.osl](../examples/shared-choices.osl) declares a list of
brands once, in a `choiceList`, and uses it four ways: in full with an extra
exclusive choice added by `concat`; filtered to the brands picked, in the
order they were shown; as the picks of an earlier question
(`bought.selected`); and through a `var` that works out the brands not yet
known. A list read from an element keeps each choice's settings.

## Grids

[grids.osl](../examples/grids.osl) asks about several ideas at once. A
`radioGrid` collects a judgment for each idea, and a second one gives each row
its own pair of end labels. The ideas a respondent would enjoy become the rows
of the later grids, through a `for` over the first grid's `rows`: a
`checkboxGrid` shown as a card sort puts each idea in the seasons it would be
used in, and a `numberGrid` asks for hours per idea, with an opt-out for the
whole question. A `textGrid` collects a name and a street for each person to
invite. The element says what each cell holds. See [grids](language.md#grids).

## Recorded answers

[recording.osl](../examples/recording.osl) asks whether the respondent has
seen a new pack, then asks for a `recording` only when they have, piping
`${seenPack.selected.label}` into its prompt. The recording is between 10 and
90 seconds and offers an opt-out for respondents who cannot record; a
follow-up `radio` is shown only to those who ticked it. A `var` reads the
recording's length from `packReaction.value.seconds`, a `display` pipes it
back, and a `terminate` ends the survey with a `complete` outcome. See
[recording](elements/recording.md).

## Research designs

[research.osl](../examples/research.osl) runs a MaxDiff, a conjoint and a text
highlighter.

1. A `table` holds each design, built before fielding: a `version` column, a
   `task` column and one row per item or profile shown.
2. A `pick` from the table's `versions` gives each respondent one version of
   it, by least fill; `featureSet.value[0].tasks` is that version's tasks.
3. A `forEach` over the tasks shows one screen per task.
4. A `maxdiff` shows its task's rows as its `set`, takes the items' wording
   from a `choiceList` through `items`, and records `most` and `least`. A
   `conjoint` shows its task's rows as its `profiles`, declares the brand and
   price attributes with their levels, offers a none option, and asks for the
   profiles side by side with `"osl/widget" = "table"`. A `var` counts, across
   the loop, the screens where the respondent chose none.

The design carries numbers and the survey carries the wording, so the wording
can be translated. The language does not build designs, and the verifier never
reads a design file: whoever fields the survey checks that the design's values
are the values the questions declare. The file ends with a `textHighlight`: a
sentence whose units are links, `[tough stains](#stains)`, with plain text and
real square brackets between them, and two pens in the colours the prompt
names. See [research designs](language.md#research-designs).

## Annotations

[annotations.osl](../examples/annotations.osl) puts `annotations` on
`metadata`, a `page`, a `group`, a `forEach` and the questions inside them, so
a host can show two ordinary `radio` questions as one mannequin. It uses keys
the specification defines (`osl/widget`, `osl/multiline`), keys in other
namespaces, structured values and an escaped literal `${`. Removing every
annotation leaves the survey's values, validation and logic unchanged. See
[annotations](language.md#annotations).

## Translations

[translations.osl](../examples/translations.osl) is written in English and
offered in French and German, each in its own translation file
([fr](../examples/translations.fr.translations.json),
[de](../examples/translations.de.translations.json)), using both dotted field
keys and nested objects. A piped prompt keeps the same
`${frequency.selected.label}` reference in every locale, and the outcome's
`message` is translated while its `label` is not. A file that leaves fields
out has them reported as missing; with both files, both locales are complete.
See [translations](language.md#translations).

## Every element

[all-resources.osl](../examples/all-resources.osl) is a coffee shop's visitor
survey that uses each of the 32 elements exactly once, one block each: a
supplied store, a shared list of drinks, a design table that also holds
prices, screening with an outcome, a quota, a randomized group holding a page,
every typed input, choice question and grid, a MaxDiff and a conjoint in one
loop, a skip, a text highlighter, a recording, a custom component and a
closing display. It is a tour of the vocabulary; the examples above show how
to combine elements for a particular purpose.
