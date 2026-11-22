# Resource catalog — working draft 0.1.0

[Specification overview](README.md) · [Shared language rules](language.md) · [Element reference](README.md#supported-element-types)

Generated from the canonical resource registry. Every current resource kind is included. Each linked JSON Schema describes the normalized IR, including nested types, required fields, bounds and defaults. HCL uses the listed attributes plus kind-specific blocks described in the specification. JSON Schema cannot express every semantic refinement; resource validators and verifier rules remain part of the normative contract.

## page

[page element guide](elements/page.md)

Declared page. Elements join it with page = name.id. The page sits in the survey where it is declared.

HCL form: one quoted identifier label.

Fields: `annotations`.

Output members accepted by kind checks: [id](expressions.md#id).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/page.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/page.ts)

Output schema: [page](outputs/page.json). Cross-field refinements remain normative in the resource module.

- **id**: Stable declared page identity, equal to its name. Use pageName.id in page membership (page = pageName.id). Example: `intro.id`.

## metadata

[metadata element guide](elements/metadata.md)

Survey envelope: name and source locale.

HCL form: anonymous block.

Fields: `annotations`, `locale`, `name`.

Output members accepted by kind checks: none.

Output members with unresolved applicability: [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/metadata.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/metadata.ts)

## scalar

[scalar element guide](elements/scalar.md)

Primitive-typed input. Binds the response to a scalar (text/paragraph/number/integer/date).

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `default`, `disabled`, `instructions`, `noAnswer`, `optional`, `page`, `prompt`, `scalar`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered).

Output members with unresolved applicability: [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/scalar.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/scalar.ts)

## recording

[recording element guide](elements/recording.md)

In-browser video or audio response capture, with optional minimum and maximum recording length, audio-only recording and upload of an existing recording.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `default`, `disabled`, `input`, `instructions`, `noAnswer`, `optional`, `page`, `prompt`, `recording`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered).

Output members with unresolved applicability: [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/recording.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/recording.ts)

## radio

[radio element guide](elements/radio.md)

Single-select input. Respondent picks one choice from a literal list or an expression.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `choices`, `default`, `disabled`, `instructions`, `optional`, `order`, `page`, `prompt`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [selected](expressions.md#selected), [choices](expressions.md#choices), [shown](expressions.md#shown).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/radio.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/radio.ts)

Output schema: [radio](outputs/radio.json). Cross-field refinements remain normative in the resource module.

- **value**: The picked value, or null. Example: `pick.value`.

- **selected**: The picked choice as `{ value, label, otherText }`, or null. `otherText` is the write-in of an `otherSpecify` choice, else null. Example: `pick.selected.otherText`.

- **choices**: Its choices and groups in the order written, with their settings. No respondent state. Example: `pick.choices`.

- **shown**: Its choices in the order this respondent saw them, groups opened in place; [] when it was not presented. Example: `pick.shown`.

- **answered**: An answer was submitted. Example: `pick.answered`.

- **presented**: Execution presented this element; false also permits an auto-set answer. Example: `pick.presented`.

## checkbox

[checkbox element guide](elements/checkbox.md)

Multi-select input. Requires at least one selection by default; optional permits empty selections. Nonempty answers obey min/max.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `choices`, `default`, `disabled`, `instructions`, `max`, `min`, `optional`, `order`, `page`, `prompt`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [selected](expressions.md#selected), [choices](expressions.md#choices), [shown](expressions.md#shown).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/checkbox.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/checkbox.ts)

Output schema: [checkbox](outputs/checkbox.json). Cross-field refinements remain normative in the resource module.

- **value**: The picked values in the order picked; null before submission, [] for a submitted empty selection on an optional question. Example: `pick.value`.

- **selected**: The picked choices as `{ value, label, otherText }` records in the order picked; [] when unanswered. Each remaining pick is ordered by when it was last made. Example: `pick.selected[0].otherText`.

- **choices**: Its choices and groups in the order written, with their settings. No respondent state. Example: `pick.choices`.

- **shown**: Its choices in the order this respondent saw them, groups opened in place; [] when it was not presented. Example: `pick.shown`.

- **answered**: An answer was submitted. Example: `pick.answered`.

- **presented**: Execution presented this element; false also permits an auto-set answer. Example: `pick.presented`.

## rank

[rank element guide](elements/rank.md)

Ranked input. Respondent ranks choices from a literal list or an expression, bounded by min/max.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `choices`, `default`, `disabled`, `instructions`, `max`, `min`, `optional`, `order`, `page`, `prompt`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [selected](expressions.md#selected), [choices](expressions.md#choices), [shown](expressions.md#shown).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/rank.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/rank.ts)

Output schema: [rank](outputs/rank.json). Cross-field refinements remain normative in the resource module.

- **value**: The ranked values in rank order, or null. Example: `order.value[0]`.

- **selected**: The ranked choices as `{ value, label, otherText }` records in rank order; [] when unanswered. Example: `order.selected[0].label`.

- **choices**: Its choices and groups in the order written, with their settings. No respondent state. Example: `order.choices`.

- **shown**: Its choices in the order this respondent saw them, groups opened in place; [] when it was not presented. Example: `order.shown`.

- **answered**: An answer was submitted. Example: `order.answered`.

- **presented**: Execution presented this element; false also permits an auto-set answer. Example: `order.presented`.

## matrix

[matrix element guide](elements/matrix.md)

Grid input. Rows × cols with per-cell semantics encoded in `answer` (pickOne/pickMany/rate/allocate).

HCL form: one quoted identifier label.

Fields: `annotations`, `answer`, `autoSet`, `cols`, `default`, `disabled`, `endLabels`, `input`, `instructions`, `noAnswer`, `optional`, `page`, `prompt`, `rows`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [rows](expressions.md#rows), [cols](expressions.md#cols), [answerCount](expressions.md#answercount).

Output members with unresolved applicability: [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/matrix.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/matrix.ts)

## maxdiff

[maxdiff element guide](elements/maxdiff.md)

MaxDiff most/least input ask. Reads sets from an upstream `sample` resource and collects per-set best/worst picks.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `default`, `disabled`, `input`, `instructions`, `items`, `leftLabel`, `noAnswer`, `page`, `prompt`, `rightLabel`, `validation`, `when`.

Output members accepted by kind checks: [presented](expressions.md#presented), [answered](expressions.md#answered), [most](expressions.md#most), [least](expressions.md#least).

Output members with unresolved applicability: [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/maxdiff.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/maxdiff.ts)

## conjoint

[conjoint element guide](elements/conjoint.md)

CBC input ask. Reads tasks from an upstream `cross` resource and collects one chosen profile per task.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `default`, `disabled`, `display`, `includeNoneOption`, `input`, `instructions`, `noAnswer`, `noneLabel`, `optional`, `page`, `profiles`, `prompt`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered).

Output members with unresolved applicability: [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/conjoint.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/conjoint.ts)

## textHighlight

[textHighlight element guide](elements/textHighlight.md)

Text highlighter input. Respondents paint passage units with colored markers. Prefer `tokens = { kind = "text", text = "…" }` for questionnaire passages; use `kind = "static"` only for explicit phrase units. Every marker requires `color`.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `default`, `disabled`, `input`, `instructions`, `markers`, `maxHighlights`, `minHighlights`, `noAnswer`, `optional`, `page`, `prompt`, `tokens`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [tokens](expressions.md#tokens), [markers](expressions.md#markers).

Output members with unresolved applicability: [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/textHighlight.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/text-highlight.ts)

## display

[display element guide](elements/display.md)

Display-only block. Renders Markdown content; binds no value but is referenceable as `<name>.presented`.

HCL form: one quoted identifier label.

Fields: `annotations`, `content`, `page`, `when`.

Output members accepted by kind checks: [presented](expressions.md#presented).

Output members with unresolved applicability: [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/display.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/display.ts)

## param

[param element guide](elements/param.md)

External binding. Pulls a value from a URL param, sample-source field, or constant.

HCL form: one quoted identifier label.

Fields: `annotations`, `choices`, `default`, `from`, `page`, `type`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered).

Output members with unresolved applicability: [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/param.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/param.ts)

## var

[var element guide](elements/var.md)

Derived binding. `expression` evaluates against scope; the result is bound to `<name>`.

HCL form: one quoted identifier label.

Fields: `annotations`, `choices`, `expression`, `items`, `page`, `type`.

Output members accepted by kind checks: [value](expressions.md#value).

Output members with unresolved applicability: [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/var.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/var.ts)

## terminate

[terminate element guide](elements/terminate.md)

End-survey directive. References a `outcome` by `code`; optional `message` shows respondent-facing copy.

HCL form: one quoted identifier label.

Fields: `annotations`, `code`, `message`, `page`, `when`.

Output members accepted by kind checks: [presented](expressions.md#presented).

Output members with unresolved applicability: [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/terminate.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/terminate.ts)

## outcome

[outcome element guide](elements/outcome.md)

Termination registry entry. Provides a code referenced by `terminate.code` plus reporting metadata.

HCL form: one quoted identifier label.

Fields: `annotations`, `disposition`, `label`.

Output members accepted by kind checks: none.

Output members with unresolved applicability: [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/outcome.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/outcome.ts)

## choiceList

[choiceList element guide](elements/choiceList.md)

Reusable list of choices and groups. A question uses it as `choices = <name>.choices`.

HCL form: one quoted identifier label.

Fields: `annotations`, `choices`.

Output members accepted by kind checks: [choices](expressions.md#choices).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/choiceList.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/choice-list.ts)

Output schema: [choiceList](outputs/choiceList.json). Cross-field refinements remain normative in the resource module.

- **choices**: Detached unevaluated choice configuration. No respondent state or template evaluation. Example: `dictionary.choices`.

## table

[table element guide](elements/table.md)

Rectangular lookup table read from a stored file (`from = file("brands.csv")`) or inline `rows`. Queried via `lookup` / `lookupRow` / `lookupRows` / `column` / `rows` — match columns are chosen at the call site, not on the table.

HCL form: one quoted identifier label.

Fields: `annotations`, `from`, `rows`, `sheet`.

Output members accepted by kind checks: none.

Output members with unresolved applicability: [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/table.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/table.ts)

## skip

[skip element guide](elements/skip.md)

Explicit jump to a named downstream question or display screen. Target must be an input or display resource — not terminate, skip, sample, or other logic.

HCL form: one quoted identifier label.

Fields: `annotations`, `page`, `target`, `when`.

Output members accepted by kind checks: [presented](expressions.md#presented).

Output members with unresolved applicability: [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/skip.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/skip.ts)

## quota

[quota element guide](elements/quota.md)

Sample-management quota group. Buckets respondents into named cells; constraints (target / max / min) are optional — bare buckets are tally counters.

HCL form: one quoted identifier label.

Fields: `annotations`, `page`, `when`.

Output members accepted by kind checks: none.

Output members with unresolved applicability: [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/quota.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/quota.ts)

## sample

[sample element guide](elements/sample.md)

Flat-pool selection. Per-respondent assignment of `pickN` items × `rounds` from a declared pool, governed by a strategy. Downstream consumers reference `<name>.assigned`.

HCL form: one quoted identifier label.

Fields: `annotations`, `items`, `page`, `pickN`, `rounds`, `strategy`, `when`.

Output members accepted by kind checks: [assigned](expressions.md#assigned).

Output members with unresolved applicability: [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/sample.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/sample.ts)

## cross

[cross element guide](elements/cross.md)

Choice-based conjoint (CBC) design. Generate a matrix (`strategy` + dimensions) or import one via `designFile = file("design.csv")`. Downstream consumers reference `<name>.assigned`.

HCL form: one quoted identifier label.

Fields: `alternativeSpecific`, `annotations`, `attributes`, `conceptsPerTask`, `designFile`, `page`, `partialProfile`, `prohibits`, `strategy`, `tasksPerVersion`, `versionAssignment`, `versions`, `when`.

Output members accepted by kind checks: [assigned](expressions.md#assigned).

Output members with unresolved applicability: [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/cross.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/cross.ts)

## forEach

[forEach element guide](elements/forEach.md)

Iterating block. Binds `<as>` to each item in `over` and renders `body` per iteration.

HCL form: one quoted identifier label.

Fields: `annotations`, `as`, `over`.

Output members accepted by kind checks: none.

Output members with unresolved applicability: [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/forEach.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/for-each.ts)

## group

[group element guide](elements/group.md)

Presentation group. Renders `body` once; optional `randomize` reorders child display without renaming them.

HCL form: one quoted identifier label.

Fields: `annotations`, `page`, `randomize`, `when`.

Output members accepted by kind checks: [presented](expressions.md#presented).

Output members with unresolved applicability: [selected](expressions.md#selected). Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/group.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/group.ts)
