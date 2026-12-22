# Open Survey Language (OSL) specification

Open Survey Language (OSL) is a declarative language for defining surveys: the
questions people answer, the data those answers produce, and the logic that
connects them. A definition can describe a short questionnaire, an adaptive
interview, or a research design with repeated choice tasks in the same
language.

OSL builds on HashiCorp Configuration Language (HCL2). It uses HCL's readable
blocks, attributes, literals and expressions, then adds survey-specific
element types, output contracts and verification rules. A `.osl` file
describes what the survey asks and how its parts depend on one another. A host
application interprets that definition to conduct the survey. HCL syntax
acceptance alone does not make a definition valid OSL.

**Version 0.1.0 · working draft · open source (Apache-2.0).** This is the
specification of the language maintained in this repository.

## Goals

- **A common language for advanced surveys.** Provide one authoring syntax for
  sophisticated survey research, from adaptive questionnaires and complex
  routing to repeated tasks, MaxDiff and conjoint studies. Questions, data and
  research logic should fit together in a shared definition.
- **First-class, type-safe piping and logic.** Make answers and other element
  outputs directly usable in question text, conditions, calculations and
  dynamic choices. Carry their types through these connections so tools can
  catch invalid references and incompatible values before a survey is fielded.
- **Portable and open source.** Enable any survey platform to adopt the
  language and implement its contracts. The goal is an openly available
  specification and open-source tooling that let definitions move between
  compatible platforms while preserving their meaning. The specification and
  tooling are licensed under Apache-2.0; see
  [governance and status](#governance-and-status).
- **Headless by design.** Define survey content, behavior and data
  independently of the respondent interface. Platforms can build different
  layouts, interaction styles and delivery experiences while honoring the same
  survey contracts.
- **Simple and human-readable.** Use clear names, familiar HCL blocks and
  concise expressions so people can read, write and review definitions
  directly. Advanced survey behavior should remain understandable without
  unnecessary boilerplate.

## The language in brief

### Elements have names and types

A survey is an ordered collection of **elements** (called resources in the
schemas and tooling). The block type selects the element's kind, and its quoted
name is its stable identifier:

```hcl
number "age" {
  integer = true
  prompt  = "How old are you?"
}
```

Here `number` is the element type, `age` is its name, and `integer = true`
allows only whole numbers. Names start with an ASCII letter, contain only
letters, digits and underscores, are at most 64 characters, are case-sensitive
and are unique in the file. `metadata` is the one element without a name. A label is wording,
not an identity; changing a choice's label does not change its value.

Every element type has its own **fields**, written in its block, and
**outputs**, which other elements read. A `radio` exposes the choice picked; a
`choiceList` exposes its list of choices; a `pick` exposes the items it gave
the respondent. Not every element collects an answer.

### Expressions wire elements together

Expressions let one element read another's outputs. In content, `${…}` pipes a
value into text; expression fields use the same references for conditions,
validation, calculations and lists of choices.

```hcl
radio "destination" {
  prompt   = "Where would you spend a free afternoon?"
  optional = true
  choices = [
    { value = "park", label = "At a park" },
    { value = "museum", label = "At a museum" }
  ]
}

text "reason" {
  prompt = "You chose ${destination.selected.label}. What appeals to you?"
  when   = destination.answered
}
```

The second element depends on the first element's answer state and selected
label. The verifier checks each reference against the element's outputs and
their types. An answer is always read through `.value`, and a list is never
read as if it were one of its items.

### Structure, flow and data

`page` nests the elements shown together on one screen, `group` orders and
conditions a run of elements, and `forEach` repeats a body over a list.
Nesting never changes an element's name. An element written outside any page
is a page of its own, and the survey's order is the order the pages and
elements are written in. `when` decides whether an element applies; `skip`,
`terminate` and `quota` route respondents and end the survey under an
`outcome`. A `mark` records an outcome and the respondent continues. `param` and `var` make supplied and worked-out values available.

`annotations` carry presentation data a host may use or ignore; they never
change values, validation or logic. A survey is written in one source locale,
and translation files supply its text in others.

[Shared language rules](language.md) defines all of this precisely. The
[expression reference](expressions.md) lists every function and member, and
[diagnostics](diagnostics.md) the levels findings are reported at.

## Supported element types

Each page explains the element's fields, outputs and rules, with a short
example. The generated [field catalog](fields.md) indexes every field of every
element.

| Area                 | Element                                    | Purpose                                          |
| -------------------- | ------------------------------------------ | ------------------------------------------------ |
| Study and structure  | [metadata](elements/metadata.md)           | Study name and source locale                     |
|                      | [page](elements/page.md)                   | One screen of nested elements                    |
|                      | [group](elements/group.md)                 | Order and condition a run of elements            |
|                      | [forEach](elements/forEach.md)             | Repeat elements over a list                      |
| Typed inputs         | [text](elements/text.md)                   | A text value                                     |
|                      | [number](elements/number.md)               | A number                                         |
|                      | [date](elements/date.md)                   | A date, to a chosen precision                    |
|                      | [time](elements/time.md)                   | A time of day                                    |
|                      | [textList](elements/textList.md)           | Several unlabelled text answers                  |
|                      | [numberList](elements/numberList.md)       | Several unlabelled number answers                |
| Choices              | [radio](elements/radio.md)                 | One choice                                       |
|                      | [checkbox](elements/checkbox.md)           | Several choices                                  |
|                      | [rank](elements/rank.md)                   | A ranking of choices                             |
| Grids                | [radioGrid](elements/radioGrid.md)         | One pick per row from the columns                |
|                      | [checkboxGrid](elements/checkboxGrid.md)   | Several picks per row from the columns           |
|                      | [numberGrid](elements/numberGrid.md)       | A number in each cell of a grid                  |
|                      | [textGrid](elements/textGrid.md)           | Text in each cell of a grid                      |
| Research             | [pick](elements/pick.md)                   | Some items from a list, such as a design version |
|                      | [maxdiff](elements/maxdiff.md)             | Most and least of one MaxDiff screen             |
|                      | [conjoint](elements/conjoint.md)           | A profile choice on one conjoint screen          |
|                      | [aiFollowUp](elements/aiFollowUp.md)       | Open-ended follow-ups tailored to an answer      |
|                      | [textHighlight](elements/textHighlight.md) | Units of a passage marked with pens              |
|                      | [recording](elements/recording.md)         | A video or audio recording                       |
| Content and data     | [display](elements/display.md)             | Content that asks nothing                        |
|                      | [choiceList](elements/choiceList.md)       | A list of choices shared by several questions    |
|                      | [param](elements/param.md)                 | A typed value supplied from outside              |
|                      | [var](elements/var.md)                     | A value worked out from others                   |
|                      | [table](elements/table.md)                 | Rows of reference data                           |
|                      | [custom](elements/custom.md)               | Something no other element describes             |
| Routing and outcomes | [outcome](elements/outcome.md)             | A way the survey can end, and its disposition    |
|                      | [mark](elements/mark.md)                   | Record an outcome and continue                   |
|                      | [terminate](elements/terminate.md)         | End the survey                                   |
|                      | [skip](elements/skip.md)                   | Jump forward to a later question, screen or page |
|                      | [quota](elements/quota.md)                 | Named cells with limits on completes             |

## Survey examples

The [example guide](examples.md) walks through the complete, synthetic `.osl`
surveys in [`examples/`](../examples/):

| Survey                                                                        | Shows                                                    |
| ----------------------------------------------------------------------------- | -------------------------------------------------------- |
| [Weekend plans](examples.md#weekend-plans)                                    | A short survey of independent questions                  |
| [Screening](examples.md#screening-and-carry-forward)                          | Screening out, then following up on earlier picks        |
| [Pages](examples.md#pages-and-initial-values)                                 | Pages, defaults and editability                          |
| [Radio and checkbox settings](examples.md#every-setting-of-a-choice-question) | Every setting of a choice question                       |
| [Shared choices](examples.md#shared-and-derived-choices)                      | One list of choices used, filtered and extended          |
| [Grids](examples.md#grids)                                                    | The four grids, a card sort and a whole-question opt-out |
| [Recording](examples.md#recorded-answers)                                     | A recorded answer with an opt-out                        |
| [Research](examples.md#research-designs)                                      | MaxDiff, conjoint and text highlighting                  |
| [Annotations](examples.md#annotations)                                        | Presentation data on pages, groups, loops and questions  |
| [Translations](examples.md#translations)                                      | One survey in three languages                            |
| [Every element](examples.md#every-element)                                    | Each element, once                                       |

## Versioning

An author never writes a minor, patch or draft version. Where an authored
document states a format version at all, it states the **major version only**,
a bare non-negative integer:

| Document                                 | Version an author writes                                                                  |
| ---------------------------------------- | ----------------------------------------------------------------------------------------- |
| A definition (`.osl`)                    | None. The language has no version attribute, and none is required or accepted.            |
| A translation file                       | `"format": "osl-translations/0"`. See [translation files](language.md#translation-files). |
| The compiled program (`--print program`) | None. It is tool output, carries no version member, and a consumer MUST NOT expect one.   |

The current major version of the language and of the translation file format
is `0`, the pre-release major. Until major version `1`, a release MAY change
the language incompatibly, and the [changelog](../CHANGELOG.md) records every
such change. From major version `1`, every change within a major version is
additive and optional, and only a breaking change increments it.

A consumer of authored documents or of the compiled program (an engine, a
validator, an admin tool) MUST accept documents of any revision of a major
version it supports, MUST treat an absent optional member as absent, and MUST
NOT require a version the document does not carry. A consumer reading JSON (a
translation file, a compiled program) MUST ignore members it does not
recognise. The verifier is stricter with a definition on purpose: an attribute
it does not know is reported, because in authored source that is far more
often a typing mistake than a newer feature.

"0.1.0" is the release number of this repository's specification, packages
and editor extension. It is for readers and for package tooling; no authored
document states it and no tool compares it.

## Open items

These are part of 0.1 as written and may still change:

- The name of [`page`](elements/page.md)'s `minSeconds`.
- The outputs of [`conjoint`](elements/conjoint.md): what `value` numbers, the
  shape of `selected`, and `none`.
- The exact definitions of the `flip` and `rotate`
  [orders](language.md#choices-and-groups).

## Governance and status

`main` is the accepted working draft. Questra is the steward and release
authority; independent governance is a future intent, not an existing
committee. Specification and implementation changes are reviewed together
through pull requests under the [contribution rules](../CONTRIBUTING.md).

The normative contract is these specification pages, the generated schemas and
catalogs, and the verifier rules they describe. JSON Schema alone cannot
express every requirement. Executable conformance tests pin the contract;
where prose and code disagree, that is a defect to resolve in both together.
MUST and MUST NOT express requirements.

See [governance](../GOVERNANCE.md) for versioning, release criteria and
acceptance policy. A working draft is not a release tag or a public standard.
The specification and tooling are licensed under the
[Apache License 2.0](../LICENSE), and contributions are accepted under the same
license; see [contributing](../CONTRIBUTING.md).
