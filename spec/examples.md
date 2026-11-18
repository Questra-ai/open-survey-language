# Survey examples

[Specification overview](README.md) · [Shared language rules](language.md) · [Element reference](README.md#supported-element-types)

These synthetic definitions demonstrate common combinations of OSL elements.
Follow each link for a complete `.osl` file that can be inspected with the shared
language tooling. They demonstrate authoring and verification; statistical design
construction, respondent rendering and fielding require a host implementation.

## Basic preferences

[Weekend preferences](../examples/weekend.osl) combines `metadata`, `oneOf` and
`manyOf`. It demonstrates numeric, string and boolean choice values, selection
bounds and an exclusive “none” choice. Start here for a short questionnaire with
independent questions.

## Screening and carry-forward

[Connected eligibility flow](../examples/connected.osl) starts with a boolean
`oneOf`, screens out ineligible respondents through `terminate` and a named
`terminationReason`, then collects activities with `manyOf`. A final `oneOf`
uses `fromSelections` so only selected activities become follow-up choices.
Its `when` condition depends on the earlier input's `answered` output.

## Piping and completion

[Piped activity survey](../examples/recording.osl) extends that strategy with
`${q1.selected.label}` in a prompt, an exclusive choice with a termination
shortcut, a corresponding explicit conditional termination, and a completion
reason. Despite the filename, this example is about connected survey logic,
not recording capture. It illustrates how identities, answers, content and
outcomes stay connected through ordinary language contracts.

## Multi-item feedback

[Neighbourhood ideas](../examples/matrix.osl) uses `matrix` to collect a boolean
judgment for each idea, followed by a `oneOf` about future updates. The row and
column configuration provides the dimensions; `answer.kind` defines what an
answer to each row means.

## Reusable and dynamic choices

[Choice dictionary outputs](../examples/choicelist-output.osl) shows how
`choiceList.choices` supplies reusable configuration to consumers.
[Natural single-choice expressions](../examples/oneof-natural.osl) demonstrates
derived choice arrays, comprehensions and predicates in `oneOf`.

[Multi-select answers](../examples/manyof-answer.osl) demonstrates `manyOf`
configuration and answer access. Compare its selected answer records with the
choice dictionary: respondent outputs carry answer information, while a dictionary
carries unevaluated choice configuration. See the [manyOf contract](elements/manyOf.md)
for the distinction between unanswered, empty and opted-out states.

## Pages and input behavior

[Declared pages](../examples/declared-pages.osl) demonstrates explicit page
identities and membership. [Page identity](../examples/oneof-page-identity.osl)
and [page telemetry](../examples/page-telemetry.osl) show identity references and
expressions consuming server-inferred timing.

[Input initialization](../examples/input-initialization.osl) combines typed
defaults, conditional editability and presentation tags. A default initializes a
draft; it is not a submitted response. Timing expressions require host
reevaluation and are not automatic advancement barriers.

## Annotations

[Annotated fit survey](../examples/annotations.osl) attaches opaque
`annotations` to `metadata`, a `page`, a `group`, a `forEach` loop and the inputs
inside them, so a front end can render two ordinary `oneOf` questions as one
mannequin. It shows namespaced keys, structured values, an escaped literal
`${`, an unknown vendor annotation, and a `tags` list coexisting with
annotations. Removing every annotation leaves the survey's values, validation
and logic unchanged; see the [annotations contract](../docs/annotations.md).

## Translations

[Two-locale activities survey](../examples/translations.osl) is authored in
English and offered in French and German. French is translated inline with
`translations` on each element, using both dotted field keys and nested objects;
German comes from the separate
[translation file](../examples/translations.de.translations.json). A piped prompt
keeps the same `${frequency.selected.label}` reference in every locale. Verified
alone, the definition reports the German translations as missing; with the file,
both locales are complete. See the [translations contract](../docs/translations.md).

## MaxDiff

[Feature prioritization](../examples/research.osl) connects three elements:

1. `sample` declares four rounds of three items drawn from a feature pool.
2. `forEach` iterates over `featureDesign.assigned`, binding one round to `task`.
3. `maxdiffPick` consumes that task's items and collects most/least judgments.

This separates the assignment design from the question that consumes each set.
Read [sample](elements/sample.md), [forEach](elements/forEach.md) and
[maxdiffPick](elements/maxdiffPick.md) for their individual contracts.

## Choice-based conjoint

[Product trade-offs](../examples/cross.osl) declares a `cross` with format and
price attributes, design dimensions and a prohibited combination. A `forEach`
passes assigned tasks to `conjointPick`, which includes a none option and a
follow-up purchase question. A `compute` traverses the loop's answer bindings.

The definition specifies design and consumption contracts. The language verifier
does not generate statistical designs or certify their quality. Importing a
design uses a named `file` and the separate import-mode constraints described in
[cross](elements/cross.md).

## Language coverage

[All resources](../examples/all-resources.osl) contains all 26 registered types,
including stored files, lookup data, external bindings, a typed function, ranking,
card sorting, recording, highlighting, quotas, groups and routing. It is a
vocabulary/conformance tour rather than a recommended single survey strategy.
Use the focused examples above when learning how to combine elements for a
particular research objective.
