# Resource catalog — working draft 0.2.0

[Specification overview](README.md) · [Shared language rules](language.md) · [Element reference](README.md#supported-element-types)

Generated from the canonical resource registry. All 30 current resource kinds are included. Each linked JSON Schema describes the normalized IR, including nested types, required fields, bounds and defaults. HCL uses the listed attributes plus kind-specific blocks described in the specification. JSON Schema cannot express every semantic refinement; resource validators and verifier rules remain part of the normative contract.

## page

[page element guide](elements/page.md)

Declared page. Resources reference it with page = name.id; optional after = other.id declares static ordering.

HCL form: one quoted identifier label.

Fields: `after`, `annotations`, `tags`, `translations`.

Output members accepted by kind checks: [id](expressions.md#id), [telemetry](expressions.md#telemetry).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/page.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/page.ts)

Output schema: [page](outputs/page.json). Cross-field refinements remain normative in the resource module.

- **id**: Stable declared page identity, equal to its name. Available before any visit; use pageName.id in native page/after relationships. This is not a visit ID. Example: `intro.id`.

- **telemetry**: Server-inferred page turnaround time. elapsedSeconds is number | null: null before a visit, grows from render-packet send until an accepted advancing response, then freezes. Includes network delay and time away; not reading or visibility evidence. Example: `intro.telemetry.elapsedSeconds`.

## metadata

[metadata element guide](elements/metadata.md)

Survey envelope: name, source locale, optional target locales, and optional study-wide sample-size goal.

HCL form: anonymous block.

Fields: `annotations`, `locale`, `locales`, `name`, `totalRespondents`, `translations`.

Output members accepted by kind checks: none.

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/metadata.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/metadata.ts)

## image

[image element guide](elements/image.md)

Image asset (PNG / JPEG / GIF / WebP / SVG). Rendered from content fields via `<img src="${name.source}" alt="${name.alt}">`. Source may be `pending` for images whose bytes are TBD.

HCL form: one quoted identifier label.

Fields: `alt`, `annotations`, `durationMs`, `height`, `mimeType`, `source`, `translations`, `width`.

Output members accepted by kind checks: [source](expressions.md#source), [alt](expressions.md#alt), [mimeType](expressions.md#mimetype), [width](expressions.md#width), [height](expressions.md#height), [durationMs](expressions.md#durationms).

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/image.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/asset.ts)

## video

[video element guide](elements/video.md)

Video asset SHOWN to the respondent (MP4 / WebM). Rendered via `<video>` / `<source src="${name.source}" type="${name.mimeType}">`. Use the `videoResponse` question kind to CAPTURE a respondent recording — `video` is for playback only. Source may be `pending`.

HCL form: one quoted identifier label.

Fields: `alt`, `annotations`, `durationMs`, `height`, `mimeType`, `source`, `translations`, `width`.

Output members accepted by kind checks: [source](expressions.md#source), [alt](expressions.md#alt), [mimeType](expressions.md#mimetype), [width](expressions.md#width), [height](expressions.md#height), [durationMs](expressions.md#durationms).

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/video.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/asset.ts)

## audio

[audio element guide](elements/audio.md)

Audio asset (MP3 / WAV). Rendered via `<audio>` / `<source src="${name.source}" type="${name.mimeType}">`. Source may be `pending`.

HCL form: one quoted identifier label.

Fields: `alt`, `annotations`, `durationMs`, `height`, `mimeType`, `source`, `translations`, `width`.

Output members accepted by kind checks: [source](expressions.md#source), [alt](expressions.md#alt), [mimeType](expressions.md#mimetype), [width](expressions.md#width), [height](expressions.md#height), [durationMs](expressions.md#durationms).

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/audio.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/asset.ts)

## file

[file element guide](elements/file.md)

Generic file asset — anything that is NOT an image, video, or audio (PDF, doc, csv, zip, …). Usually rendered as a download link: `<a href="${name.source}">`. Source may be `pending`.

HCL form: one quoted identifier label.

Fields: `alt`, `annotations`, `durationMs`, `height`, `mimeType`, `source`, `translations`, `width`.

Output members accepted by kind checks: [source](expressions.md#source), [alt](expressions.md#alt), [mimeType](expressions.md#mimetype), [width](expressions.md#width), [height](expressions.md#height), [durationMs](expressions.md#durationms).

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/file.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/asset.ts)

## scalar

[scalar element guide](elements/scalar.md)

Primitive-typed input. Binds the response to a scalar (text/paragraph/number/integer/boolean/date), or — with `repeat = { min, max }` — a list of N such scalars sharing one prompt.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `default`, `disabled`, `input`, `instructions`, `noAnswer`, `optional`, `page`, `prompt`, `repeat`, `scalar`, `tags`, `translations`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered).

Output members with unresolved applicability: [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/scalar.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/scalar.ts)

## videoResponse

[videoResponse element guide](elements/videoResponse.md)

In-browser video or audio response capture. Maps to Qualtrics Video Response (`FileUpload` + `VideoCapture`), ConfirmIt `<VideoCapture>`, and Decipher `mediatestimonial.2` (`mediatestimonial:mintimelimit` / `mediatestimonial:timelimit` / `mediatestimonial:audioonly`).

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `default`, `disabled`, `input`, `instructions`, `noAnswer`, `optional`, `page`, `prompt`, `recording`, `tags`, `translations`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered).

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/videoResponse.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/video-response.ts)

## oneOf

[oneOf element guide](elements/oneOf.md)

Single-select input. Respondent picks one choice from a ChoiceSource.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `choices`, `default`, `disabled`, `input`, `instructions`, `noAnswer`, `optional`, `page`, `prompt`, `tags`, `translations`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected), [otherText](expressions.md#othertext), [noAnswer](expressions.md#noanswer).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/oneOf.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/one-of.ts)

Output schema: [oneOf](outputs/oneOf.json). Cross-field refinements remain normative in the resource module.

- **value**: Submitted typed value or null. Example: `pick.value`.

- **selected**: Nullable submitted value/resolved-label snapshot; configuration is separate. Example: `pick.selected.label`.

- **answered**: A choice or explicit opt-out was submitted. Example: `pick.answered`.

- **presented**: Execution presented this resource. Example: `pick.presented`.

- **otherText**: Submitted other-specify text, or null. Example: `pick.otherText`.

- **noAnswer**: Submitted opt-out code, or null. Example: `pick.noAnswer`.

- **entryTrace**: Character-length samples; null when disabled, empty before sampling. Example: `pick.entryTrace`.

## manyOf

[manyOf element guide](elements/manyOf.md)

Multi-select input. Requires at least one selection by default; optional permits empty selections. Nonempty answers obey min/max.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `choices`, `default`, `disabled`, `input`, `instructions`, `max`, `min`, `noAnswer`, `optional`, `page`, `prompt`, `tags`, `translations`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [selected](expressions.md#selected), [noAnswer](expressions.md#noanswer).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/manyOf.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/many-of.ts)

Output schema: [manyOf](outputs/manyOf.json). Cross-field refinements remain normative in the resource module.

- **value**: Submitted typed choice values in selection order; null before submission or on opt-out, [] for a submitted empty selection on an optional question. Example: `pick.value`.

- **selected**: Clean submitted value/resolved-label records in value order, with per-choice nullable otherText and entryTrace; [] when unanswered or opted out. No choice configuration. Example: `pick.selected[0].otherText`.

- **answered**: An array (including empty) or explicit opt-out was submitted. Example: `pick.answered`.

- **presented**: Execution presented this resource; false also permits an auto-set answer. Example: `pick.presented`.

- **noAnswer**: Submitted opt-out code, or null. An explicit opt-out satisfies requiredness and bypasses value predicates and count bounds. Example: `pick.noAnswer`.

## orderOf

[orderOf element guide](elements/orderOf.md)

Ranked input. Respondent ranks choices from a ChoiceSource (optionally min/max bounded).

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `choices`, `default`, `disabled`, `input`, `instructions`, `max`, `min`, `noAnswer`, `optional`, `page`, `prompt`, `tags`, `translations`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered).

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/orderOf.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/order-of.ts)

## matrix

[matrix element guide](elements/matrix.md)

Grid input. Rows × cols with per-cell semantics encoded in `answer` (pickOne/pickMany/rate/allocate).

HCL form: one quoted identifier label.

Fields: `annotations`, `answer`, `autoSet`, `cols`, `default`, `disabled`, `endLabels`, `input`, `instructions`, `noAnswer`, `optional`, `page`, `prompt`, `rows`, `tags`, `translations`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [rows](expressions.md#rows), [cols](expressions.md#cols), [answerCount](expressions.md#answercount).

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/matrix.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/matrix.ts)

## cardSort

[cardSort element guide](elements/cardSort.md)

Card-to-category assignment input. Cards are assigned to one category (`assignOne`) or multiple categories (`assignMany`).

HCL form: one quoted identifier label.

Fields: `annotations`, `answer`, `autoSet`, `cardColumns`, `cards`, `categories`, `default`, `disabled`, `input`, `instructions`, `noAnswer`, `optional`, `page`, `perCategory`, `prompt`, `tags`, `translations`, `unassignedLabel`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [cards](expressions.md#cards), [categories](expressions.md#categories).

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/cardSort.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/card-sort.ts)

## maxdiffPick

[maxdiffPick element guide](elements/maxdiffPick.md)

MaxDiff most/least input ask. Reads sets from an upstream `sample` resource and collects per-set best/worst picks.

HCL form: one quoted identifier label.

Fields: `anchor`, `annotations`, `autoSet`, `default`, `disabled`, `input`, `instructions`, `items`, `leftLabel`, `noAnswer`, `optional`, `page`, `prompt`, `rightLabel`, `tags`, `translations`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [most](expressions.md#most), [least](expressions.md#least).

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/maxdiffPick.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/maxdiff-pick.ts)

## conjointPick

[conjointPick element guide](elements/conjointPick.md)

CBC input ask. Reads tasks from an upstream `cross` resource and collects one chosen profile per task.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `default`, `disabled`, `display`, `dualChoice`, `includeNoneOption`, `input`, `instructions`, `noAnswer`, `noneLabel`, `optional`, `page`, `profiles`, `prompt`, `tags`, `translations`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered).

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/conjointPick.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/conjoint-pick.ts)

## textHighlight

[textHighlight element guide](elements/textHighlight.md)

Text highlighter input. Respondents paint passage units with colored markers. Prefer `tokens = { kind = "text", text = "…" }` for questionnaire passages; use `kind = "static"` only for explicit phrase units. Every marker requires `color`.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `default`, `disabled`, `input`, `instructions`, `markers`, `maxHighlights`, `minHighlights`, `noAnswer`, `optional`, `page`, `prompt`, `tags`, `tokens`, `translations`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [tokens](expressions.md#tokens), [markers](expressions.md#markers).

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/textHighlight.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/text-highlight.ts)

## present

[present element guide](elements/present.md)

Display-only block. Renders HTML content; binds no value but is referenceable as `<name>.presented`.

HCL form: one quoted identifier label.

Fields: `annotations`, `content`, `page`, `tags`, `translations`, `when`.

Output members accepted by kind checks: [presented](expressions.md#presented).

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/present.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/present.ts)

## receive

[receive element guide](elements/receive.md)

External binding. Pulls a value from a URL param, sample-source field, or constant. Decipher export: extraVariables / samplesource var — see core/docs/platform-decipher.md.

HCL form: one quoted identifier label.

Fields: `annotations`, `choices`, `default`, `from`, `page`, `tags`, `translations`, `type`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered).

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/receive.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/receive.ts)

## compute

[compute element guide](elements/compute.md)

Derived binding. `expression` evaluates against scope; the result is bound to `<name>`.

HCL form: one quoted identifier label.

Fields: `annotations`, `choices`, `expression`, `items`, `page`, `tags`, `translations`, `type`.

Output members accepted by kind checks: [value](expressions.md#value).

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/compute.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/compute.ts)

## function

[function element guide](elements/function.md)

Named callable with typed params/returns and an imperative statement body. Migration-only — not for greenfield questionnaire programming.

HCL form: one quoted identifier label.

Fields: `annotations`, `return`, `returns`, `translations`.

Output members accepted by kind checks: none.

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/function.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/function.ts)

## terminate

[terminate element guide](elements/terminate.md)

End-survey directive. References a `terminationReason` by `code`; optional `message` shows respondent-facing copy.

HCL form: one quoted identifier label.

Fields: `annotations`, `code`, `message`, `page`, `tags`, `translations`, `when`.

Output members accepted by kind checks: [presented](expressions.md#presented).

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/terminate.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/terminate.ts)

## terminationReason

[terminationReason element guide](elements/terminationReason.md)

Termination registry entry. Provides a code referenced by `terminate.code` plus reporting metadata.

HCL form: one quoted identifier label.

Fields: `annotations`, `disposition`, `label`, `translations`.

Output members accepted by kind checks: none.

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/terminationReason.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/termination-reason.ts)

## choiceList

[choiceList element guide](elements/choiceList.md)

Reusable list of choices. Spliced into any Ask via `ChoiceSource = { kind: "fromList", listName: "<name>" }`.

HCL form: one quoted identifier label.

Fields: `annotations`, `choices`, `translations`.

Output members accepted by kind checks: [choices](expressions.md#choices).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/choiceList.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/choice-list.ts)

Output schema: [choiceList](outputs/choiceList.json). Cross-field refinements remain normative in the resource module.

- **choices**: Detached unevaluated choice configuration. No respondent state or template evaluation. Example: `dictionary.choices`.

## table

[table element guide](elements/table.md)

Rectangular lookup table over a `file` asset (CSV/xlsx) or inline `rows`. Queried via `lookup` / `lookupRow` / `lookupRows` / `column` / `rows` — match columns are chosen at the call site, not on the table.

HCL form: one quoted identifier label.

Fields: `annotations`, `from`, `rows`, `sheet`, `translations`.

Output members accepted by kind checks: none.

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/table.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/table.ts)

## goto

[goto element guide](elements/goto.md)

Explicit jump to a named downstream question or present screen. Target must be an input or present resource — not terminate, goto, sample, or other logic.

HCL form: one quoted identifier label.

Fields: `annotations`, `page`, `tags`, `target`, `translations`, `when`.

Output members accepted by kind checks: [presented](expressions.md#presented).

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/goto.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/goto.ts)

## quota

[quota element guide](elements/quota.md)

Sample-management quota group. Buckets respondents into named cells; constraints (target / max / min / *Percent) are optional — bare buckets are tally counters.

HCL form: one quoted identifier label.

Fields: `annotations`, `page`, `tags`, `translations`, `when`.

Output members accepted by kind checks: none.

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/quota.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/quota.ts)

## sample

[sample element guide](elements/sample.md)

Flat-pool selection. Per-respondent assignment of `pickN` items × `rounds` from a declared pool, governed by a strategy. Downstream consumers reference `<name>.assigned`.

HCL form: one quoted identifier label.

Fields: `annotations`, `items`, `page`, `pickN`, `rounds`, `strategy`, `tags`, `translations`, `when`.

Output members accepted by kind checks: [assigned](expressions.md#assigned).

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/sample.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/sample.ts)

## cross

[cross element guide](elements/cross.md)

Sawtooth-aligned CBC design. Generate a matrix (`strategy` + dimensions) or import one via `designFile` (a resolved `file` asset). Downstream consumers reference `<name>.assigned`.

HCL form: one quoted identifier label.

Fields: `alternativeSpecific`, `annotations`, `attributes`, `conceptsPerTask`, `designFile`, `page`, `partialProfile`, `prohibits`, `strategy`, `tags`, `tasksPerVersion`, `translations`, `versionAssignment`, `versions`, `when`.

Output members accepted by kind checks: [assigned](expressions.md#assigned).

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/cross.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/cross.ts)

## forEach

[forEach element guide](elements/forEach.md)

Iterating block. Binds `<as>` to each item in `over` and renders `body` per iteration.

HCL form: one quoted identifier label.

Fields: `annotations`, `as`, `over`, `page`, `separator`, `tags`, `translations`.

Output members accepted by kind checks: [presented](expressions.md#presented).

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/forEach.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/for-each.ts)

## group

[group element guide](elements/group.md)

Presentation group. Renders `body` once; optional `randomize` reorders child display without renaming them.

HCL form: one quoted identifier label.

Fields: `annotations`, `page`, `randomize`, `separator`, `tags`, `translations`, `when`.

Output members accepted by kind checks: [presented](expressions.md#presented).

Output members with unresolved applicability: [entryTrace](expressions.md#entrytrace), [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/group.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/group.ts)
