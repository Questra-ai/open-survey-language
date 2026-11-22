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

## Piping and completion

[Piped activity survey](../examples/recording.osl) extends that strategy with
`${q1.selected.label}` in a prompt, an exclusive choice with a termination
shortcut, a corresponding explicit conditional termination, and a completion
reason. Despite the filename, this example is about connected survey logic,
not recording capture. It illustrates how identities, answers, content and
outcomes stay connected through ordinary language contracts.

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

[Declared pages](../examples/declared-pages.osl) demonstrates explicit page
identities and membership. [Page identity](../examples/radio-page-identity.osl)
shows identity references.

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

[Feature prioritization](../examples/research.osl) connects three elements:

1. `sample` declares four rounds of three items drawn from a feature pool.
2. `forEach` iterates over `featureDesign.assigned`, binding one round to `task`.
3. `maxdiff` consumes that task's items and collects most/least judgments.

This separates the assignment design from the question that consumes each set.
Read [sample](elements/sample.md), [forEach](elements/forEach.md) and
[maxdiff](elements/maxdiff.md) for their individual contracts.

## Choice-based conjoint

[Product trade-offs](../examples/cross.osl) declares a `cross` with format and
price attributes, design dimensions and a prohibited combination. A `forEach`
passes assigned tasks to `conjoint`, which includes a none option and a
follow-up purchase question. A `var` traverses the loop's answer bindings.

The definition specifies design and consumption contracts. The language verifier
does not generate statistical designs or certify their quality. Importing a
design uses a named `file` and the separate import-mode constraints described in
[cross](elements/cross.md).

## Language coverage

[All resources](../examples/all-resources.osl) contains every registered type,
including stored files, lookup data, external bindings, ranking,
recording, highlighting, quotas, groups and routing. It is a
vocabulary/conformance tour rather than a recommended single survey strategy.
Use the focused examples above when learning how to combine elements for a
particular research objective.
