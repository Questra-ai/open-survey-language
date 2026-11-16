# Open Survey Language (OSL) specification

Open Survey Language (OSL) is a declarative language for defining surveys: the questions people answer,
the data those answers produce, and the logic that connects them. A definition
can describe a short questionnaire, an adaptive interview, or a research design
with repeated choice tasks in the same language.

OSL builds on HashiCorp Configuration Language (HCL2). It uses HCL's readable
blocks, attributes, literals and expressions as an authoring foundation, then
adds survey-specific element types, output contracts and verification rules.
A `.osl` file describes what the survey asks and how its parts depend on one
another. A host application interprets that definition to conduct the survey.
HCL syntax acceptance alone does not make a definition valid OSL.

**Working draft 0.2.0 · open source (Apache-2.0) · not feature complete.** This is the specification for the
current language maintained in this repository.

## Goals

- **A common language for advanced surveys.** Provide one authoring syntax for
  sophisticated survey research, from adaptive questionnaires and complex routing
  to repeated tasks, MaxDiff and conjoint studies. Questions, data and research
  logic should fit together in a shared definition.
- **First-class, type-safe piping and logic.** Make answers and other element
  outputs directly usable in question text, conditions, calculations and dynamic
  choices. Carry their types through these connections so tools can catch invalid
  references and incompatible values before a survey is fielded.
- **Portable and open source.** Enable any survey platform to adopt the language
  and implement its contracts. The goal is an openly available specification and
  open-source tooling that let definitions move between compatible platforms
  while preserving their meaning. The specification and tooling are licensed
  under Apache-2.0; see [governance and status](#governance-and-status).
- **Headless by design.** Define survey content, behavior and data independently
  of the respondent interface. Platforms can build different layouts, interaction
  styles and delivery experiences while honoring the same survey contracts.
- **Simple and human-readable.** Use clear names, familiar HCL blocks and concise
  expressions so people can read, write and review definitions directly. Advanced
  survey behavior should remain understandable without unnecessary boilerplate.
- **Efficient for agent authoring.** Keep definitions compact and consistent so
  AI agents can generate, inspect and revise surveys with fewer tokens and less
  repetitive structure, while keeping the same definitions easy for people to
  review.

## Shared language machinery

### Elements have identities and types

A survey is an ordered collection of **elements**, called **resources** in the
schemas and tooling. The block type selects the element kind, and its quoted name
is its stable identifier:

```hcl
scalar "age" {
  scalar = "integer"
  prompt = "How old are you?"
}
```

Here `scalar` is the element type, `age` is its identifier, and `scalar = "integer"`
configures its value type. Names must start with an ASCII letter, contain only
letters, digits and underscores, and be at most 64 characters. They must be unique
within the applicable composition scope. `metadata` is the anonymous exception.
Display labels are separate from identities; changing a choice label does not
change its typed value.

Every element type defines its own **inputs** and **outputs**. Inputs are the
configuration authored in its block, including any expressions it consumes.
Outputs are the values or state another element can reference. A `oneOf` exposes
a submitted choice; a `choiceList` exposes reusable choice configuration; a
`sample` exposes assignment rounds. Declaring a field does not automatically make
it an expression-visible output, and not every element collects an answer.

### Expressions wire elements together

Expressions let one element consume another's outputs. Content piping uses
`${...}` to insert values into text; expression fields can use those same bindings
for conditions, validation, calculations and choice sources.

```hcl
oneOf "destination" {
  prompt = "Where would you spend a free afternoon?"
  choices = [
    { value = "park", label = "At a park" },
    { value = "museum", label = "At a museum" }
  ]
}

scalar "reason" {
  scalar = "text"
  prompt = "You chose ${destination.selected.label}. What appeals to you?"
  when = destination.answered
}
```

The second element depends on the first element's answer state and selected label.
The verifier checks supported members and references using their scope and types.
Expressions also support operators, registered calls, indexing and comprehensions;
arrays require explicit traversal rather than implicit property broadcasting.

### Composition connects data, presentation and flow

`group` composes related elements and `forEach` repeats a body over a collection.
`page` declares a page that several elements share; `page = intro.id` assigns
membership. An element that names no page is a page of its own, and the survey's
order is the order the pages and elements are written in. Conditional participation uses
`when`; `goto` and `terminate` express routing and outcomes. Data elements such as
`receive` and `compute` make external and derived values available to the flow.

Respondent inputs distinguish visibility, initial values, editability and submitted
answers. `default` initializes a draft once, `disabled` controls editing, and
`autoSet` has separate skip-and-bind semantics. Presentation `tags` are opaque
preferences and cannot alter those rules. Freeform `annotations`, an opaque
key-value bag on any element, are likewise stored and passed through without
changing values, validation or logic.

A definition is authored in a source locale (`metadata.locale`). `translations`
on any element, or separate translation files, supply its human-readable text in
the target locales listed in `metadata.locales`; the verifier reports what is
missing or orphaned per locale.

Read [Shared language machinery](language.md) for HCL mapping, identity and scope,
types, choice sources, piping, expression rules, composition and conformance.
Use the [expression reference](expressions.md) for callable signatures and member
contracts, and [diagnostics](diagnostics.md) to interpret validation results.
[Writing OSL: lean authoring](authoring.md) shows how to write the shortest
correct definition, by hand or by tool.

## Supported element types

Each page explains the element's purpose, configuration inputs, outputs and
dependencies, with links to complete schemas and synthetic examples. The
[generated field catalog](fields.md) remains the exhaustive field index for all
30 registered types.

| Area                 | Element                                            | Purpose                                           |
| -------------------- | -------------------------------------------------- | ------------------------------------------------- |
| Study and structure  | [metadata](elements/metadata.md)                   | Study name, locales and respondent goal           |
|                      | [page](elements/page.md)                           | Page identity, membership, ordering and telemetry |
|                      | [group](elements/group.md)                         | Compose related elements and their ordering       |
|                      | [forEach](elements/forEach.md)                     | Repeat elements over a collection                 |
| Respondent inputs    | [scalar](elements/scalar.md)                       | Text, numeric, boolean and date values            |
|                      | [oneOf](elements/oneOf.md)                         | One selected choice                               |
|                      | [manyOf](elements/manyOf.md)                       | Multiple selected choices                         |
|                      | [orderOf](elements/orderOf.md)                     | Ranked choices                                    |
|                      | [matrix](elements/matrix.md)                       | Answers across row and column dimensions          |
|                      | [cardSort](elements/cardSort.md)                   | Card-to-category assignments                      |
|                      | [maxdiffPick](elements/maxdiffPick.md)             | Most/least choices within a task                  |
|                      | [conjointPick](elements/conjointPick.md)           | A profile choice within a conjoint task           |
|                      | [videoResponse](elements/videoResponse.md)         | Respondent video or audio recordings              |
|                      | [textHighlight](elements/textHighlight.md)         | Passage annotations with markers                  |
| Content and data     | [present](elements/present.md)                     | Display content without collecting an answer      |
|                      | [choiceList](elements/choiceList.md)               | Reusable choice configuration                     |
|                      | [table](elements/table.md)                         | Tabular lookup data                               |
|                      | [image](elements/image.md)                         | Image assets                                      |
|                      | [video](elements/video.md)                         | Playback video assets                             |
|                      | [audio](elements/audio.md)                         | Audio assets                                      |
|                      | [file](elements/file.md)                           | Data files and downloads                          |
|                      | [receive](elements/receive.md)                     | Typed external bindings                           |
|                      | [compute](elements/compute.md)                     | Typed derived values                              |
|                      | [function](elements/function.md)                   | Typed custom callables                            |
| Routing and outcomes | [goto](elements/goto.md)                           | Jump to a downstream question or screen           |
|                      | [quota](elements/quota.md)                         | Recruitment buckets and constraints               |
|                      | [terminate](elements/terminate.md)                 | End a survey path                                 |
|                      | [terminationReason](elements/terminationReason.md) | Named outcome codes and dispositions              |
| Research designs     | [sample](elements/sample.md)                       | Assign sets of items from a pool                  |
|                      | [cross](elements/cross.md)                         | Declare generated or imported conjoint designs    |

## Survey examples

The [example guide](examples.md) explains how the elements work together in each
case and links to complete `.osl` definitions. These are synthetic authoring and
conformance examples.

| Survey strategy                                   | Elements working together                      | Guide                                                                    |
| ------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------ |
| A short preference survey                         | metadata, oneOf, manyOf                        | [Basic preferences](examples.md#basic-preferences)                       |
| Screen eligibility, then follow up on selections  | oneOf, manyOf, terminate, terminationReason    | [Screening and carry-forward](examples.md#screening-and-carry-forward)   |
| Personalize prompts and record outcomes           | Selection outputs, content piping, termination | [Piping and completion](examples.md#piping-and-completion)               |
| Compare several ideas on one grid                 | matrix, oneOf                                  | [Multi-item feedback](examples.md#multi-item-feedback)                   |
| Reuse and filter a choice dictionary              | choiceList, oneOf, expressions                 | [Reusable and dynamic choices](examples.md#reusable-and-dynamic-choices) |
| Organize questions and initialize editable drafts | page, scalar, oneOf, manyOf                    | [Pages and input behavior](examples.md#pages-and-input-behavior)         |
| Give a front end opaque rendering hints           | Annotations on page, group, forEach, inputs    | [Annotations](examples.md#annotations)                                   |
| Offer one survey in several languages             | metadata locales, inline and file translations | [Translations](examples.md#translations)                                 |
| Prioritize features with best/worst tasks         | sample, forEach, maxdiffPick                   | [MaxDiff](examples.md#maxdiff)                                           |
| Evaluate attribute trade-offs                     | cross, forEach, conjointPick, compute          | [Choice-based conjoint](examples.md#choice-based-conjoint)               |
| Explore the complete element vocabulary           | All registered types                           | [Language coverage](examples.md#language-coverage)                       |

## Versioning

An author never writes a minor, patch or draft version. Where an authored document
states a format version at all, it states the **major version only**, a bare
non-negative integer:

| Document                                 | Version an author writes                                                                  |
| ---------------------------------------- | ----------------------------------------------------------------------------------------- |
| A definition (`.osl`)                    | None. The language has no version attribute, and none is required or accepted.            |
| A translation file                       | `"format": "osl-translations/0"`. See [translations](../docs/translations.md#versioning). |
| The compiled program (`--print program`) | None. It is tool output, carries no version member, and a consumer MUST NOT expect one.   |

The current major version of the language and of the translation file format is
`0`, the pre-release major. OSL is a working draft: until major version `1`, a
revision MAY still change or remove something, and such changes are recorded in the
[changelog](../CHANGELOG.md). From major version `1`, every change within a major
version is additive and optional, and only a breaking change increments it.

A consumer of authored documents or of the compiled program (an engine, a
validator, an admin tool) follows these rules in major version `0` as it will
from `1`: it MUST accept documents written against any earlier or later revision
of a major version it supports, MUST treat an absent optional member as absent,
and MUST NOT require a version the document does not carry. A consumer reading
JSON (a translation file, a compiled program) MUST ignore members it does not
recognise. The verifier is stricter with a definition on purpose: an attribute it
does not know is reported, because in authored source that is far more often a
typing mistake than a newer feature.

"Working draft 0.2.0" on these pages is the release number of this repository's
packages and editor extension. It is for readers and for package tooling; no
authored document states it and no tool compares it.

## Governance and status

`main` is the accepted working draft. Questra is the steward and release authority;
independent governance is a future intent, not an
existing committee. Specification and implementation changes are reviewed together
through pull requests under the [contribution rules](../CONTRIBUTING.md).

The normative contract includes these specification pages, generated schemas and
catalogs, linked accepted behavior contracts, and the canonical HCL mappings,
semantic refinements and verifier rules. JSON Schema alone cannot express every
requirement. Executable conformance tests pin the contract; prose/code conflicts
are defects to resolve together. MUST and MUST NOT express requirements. Historical
design discussions and pending proposals do not override implemented contracts.

See [governance](../GOVERNANCE.md) for versioning, release criteria and
acceptance policy. A working draft is not a release tag or a public standard.
The specification and tooling are licensed under the
[Apache License 2.0](../LICENSE), and contributions are accepted under the same
license; see [contributing](../CONTRIBUTING.md).
