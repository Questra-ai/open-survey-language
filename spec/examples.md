# Survey examples

[Specification overview](README.md) · [Shared language rules](language.md) · [Element reference](README.md#supported-element-types)

These synthetic definitions demonstrate common combinations of OSL elements.
Follow each link for a complete `.osl` file that can be inspected with the shared
language tooling. They demonstrate authoring and verification; statistical design
construction, respondent rendering and fielding require a host implementation.

## Basic preferences

[Weekend preferences](../examples/weekend.osl) combines `metadata`, `radio` and
`checkbox`. It demonstrates numeric, string and boolean choice values, selection
bounds and an exclusive “none” choice. Start here for a short questionnaire with
independent questions.

## Screening and carry-forward

[Connected eligibility flow](../examples/connected.osl) starts with a boolean
`radio`, screens out ineligible respondents through `terminate` and a named
`outcome`, then collects activities with `checkbox`. A final `radio`
takes its choices from `activities.shown`, filtered to the activities picked,
so only selected activities become follow-up choices, in the order they were shown.
Its `when` condition depends on the earlier input's `answered` output.

## Recorded answers

[Packaging reactions](../examples/recording.osl) asks whether the respondent has
seen a new pack, then asks for a `recording` only when they have, piping
`${seenPack.selected.label}` into its prompt. The recording is between 10 and 90
seconds and offers an opt-out for respondents who cannot record; a follow-up
`radio` is shown only to those who ticked it. A `var` reads the recording's
length from `packReaction.value.seconds`, a `display` pipes it back, and a
`terminate` ends the survey with a named `outcome`. See
[recording](elements/recording.md) for the value, the opt-out and the
`transcript` output.

## Multi-item feedback

[Neighbourhood ideas](../examples/grids.osl) asks about several ideas at once
with grids. A `radioGrid` collects a judgment for each idea and a second one
gives each row its own pair of end labels. The ideas a respondent would enjoy
become the rows of the later grids, through a `for` over the first grid's
`rows`: a `checkboxGrid` shown as a card sort puts each idea in the seasons it
would be used, and a `numberGrid` asks for hours per idea, with a whole-question
opt-out. A `textGrid` collects a name and a street for each person to invite.
The element says what each cell holds; there is no separate answer mode.

## Reusable and dynamic choices

[Choice dictionary outputs](../examples/choicelist-output.osl) shows how
`choiceList.choices` supplies reusable configuration to consumers.
[Natural single-choice expressions](../examples/radio-natural.osl) demonstrates
derived choice arrays, comprehensions and predicates in `radio`.

[Multi-select answers](../examples/checkbox-answer.osl) demonstrates `checkbox`
configuration and answer access. Compare its selected answer records with the
choice dictionary: respondent outputs carry answer information, while a dictionary
carries unevaluated choice configuration. It groups its choices, each group with
its own order. See the [checkbox contract](elements/checkbox.md) for the
distinction between unanswered and empty states.

## Pages and input behavior

[Pages](../examples/declared-pages.osl) nests two questions on one page beside
elements that are pages of their own. [A radio on a page](../examples/radio-page-identity.osl)
shows a fully configured `radio` nested in a page.

[Input initialization](../examples/input-initialization.osl) combines typed
defaults and conditional editability. A default initializes a
draft; it is not a submitted response. Timing expressions require host
reevaluation and are not automatic advancement barriers.

## Annotations

[Annotated fit survey](../examples/annotations.osl) attaches `annotations` to
`metadata`, a `page`, a `group`, a `forEach` loop and the inputs inside them,
so a host can show two ordinary `radio` questions as one mannequin. It shows
keys the specification defines (`osl/widget`, `osl/multiline`), keys in other
namespaces, structured values and an escaped literal `${`. Removing every
annotation leaves the survey's values, validation and logic unchanged; see the
[annotations contract](../docs/annotations.md).

## Translations

[Two-locale activities survey](../examples/translations.osl) is authored in
English and offered in French and German, each in its own translation file
([fr](../examples/translations.fr.translations.json),
[de](../examples/translations.de.translations.json)), using both dotted field
keys and nested objects. A piped prompt keeps the same
`${frequency.selected.label}` reference in every locale. A file that leaves
fields out has them reported as missing; with both files, both locales are
complete. See the [translations contract](../docs/translations.md).

## MaxDiff

[Research designs](../examples/research.osl) runs a MaxDiff through four
elements:

1. A `table` holds the design, built before fielding: a `version` column, a
   `task` column and one row per item shown.
2. `assign` gives each respondent one version of it, by least fill, and exposes
   that version's `tasks`.
3. `forEach` iterates over `featureSets.tasks`, binding one task's rows to `task`.
4. `maxdiff` shows that task as its `set`, words the items from a `choiceList`
   through `items`, and collects `most` and `least`.

The design carries numbers and the survey carries the wording, so the wording
can be translated. Read [assign](elements/assign.md), [forEach](elements/forEach.md)
and [maxdiff](elements/maxdiff.md) for their individual contracts.

## Choice-based conjoint

The same file runs a conjoint the same way: a design table with one row per
profile and a column per attribute, an `assign`, and a `forEach` that passes
each task to `conjoint` as its `profiles`. The `conjoint` declares the brand and
price attributes with their levels and offers a none option; the
`"osl/widget" = "table"` annotation asks for the profiles side by side. A `var`
counts, across the loop, the screens where the respondent chose none.

The language does not generate statistical designs or certify their quality, and
the verifier never reads a design file. Whoever fields the survey checks that the
design's values are values the questions declare; see
[assign](elements/assign.md).

## Text highlighting

The same file ends with a `textHighlight`: a sentence whose units are written as
links, `[tough stains](#stains)`, with plain text and real square brackets
between them, and two pens with the colours the prompt names. Its answer maps
each unit's key to the pen applied, as in `claimReaction.value.stains`. See
[textHighlight](elements/textHighlight.md).

## Language coverage

[All resources](../examples/all-resources.osl) contains every registered type,
including stored files, lookup data, external bindings, ranking,
recording, highlighting, quotas, groups and routing. It is a
vocabulary/conformance tour rather than a recommended single survey strategy.
Use the focused examples above when learning how to combine elements for a
particular research objective.
