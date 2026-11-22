# Resource catalog — working draft 0.1.0

[Specification overview](README.md) · [Shared language rules](language.md) · [Element reference](README.md#supported-element-types)

Generated from the canonical resource registry. Every current resource kind is included. Each linked JSON Schema describes the normalized IR, including nested types, required fields, bounds and defaults. HCL uses the listed attributes plus kind-specific blocks described in the specification. JSON Schema cannot express every semantic refinement; resource validators and verifier rules remain part of the normative contract.

## page

[page element guide](elements/page.md)

One screen. Its elements are nested inside it and keep their own names; optional `minSeconds` and `when`.

HCL form: one quoted identifier label.

Fields: `annotations`, `minSeconds`, `when`.

Output members accepted by kind checks: none.

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/page.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/page.ts)

Output schema: [page](outputs/page.json). Cross-field refinements remain normative in the resource module.

## metadata

[metadata element guide](elements/metadata.md)

Survey envelope: name and source locale.

HCL form: anonymous block.

Fields: `annotations`, `locale`, `name`.

Output members accepted by kind checks: none.

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/metadata.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/metadata.ts)

Output schema: [metadata](outputs/metadata.json). Cross-field refinements remain normative in the resource module.

## text

[text element guide](elements/text.md)

Text input. Collects a string, limited by minLength, maxLength, format and pattern.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `default`, `disabled`, `format`, `instructions`, `maxLength`, `messages`, `minLength`, `optOut`, `optional`, `pattern`, `placeholder`, `prompt`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [optOut](expressions.md#optout).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/text.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/text.ts)

Output schema: [text](outputs/text.json). Cross-field refinements remain normative in the resource module.

- **value**: The submitted text, or null. Example: `city.value`.

- **optOut**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `city.optOut`.

- **answered**: An answer or an opt-out was submitted. Example: `city.answered`.

- **presented**: Execution presented this element; false also for an answer recorded by autoSet. Example: `city.presented`.

## number

[number element guide](elements/number.md)

Number input. Collects a number, whole when integer = true, between min and max.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `default`, `disabled`, `instructions`, `integer`, `max`, `messages`, `min`, `optOut`, `optional`, `placeholder`, `prefix`, `prompt`, `suffix`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [optOut](expressions.md#optout).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/number.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/number.ts)

Output schema: [number](outputs/number.json). Cross-field refinements remain normative in the resource module.

- **value**: The submitted number, or null. An integer when integer = true. Example: `age.value`.

- **optOut**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `age.optOut`.

- **answered**: An answer or an opt-out was submitted. Example: `age.answered`.

- **presented**: Execution presented this element; false also for an answer recorded by autoSet. Example: `age.presented`.

## date

[date element guide](elements/date.md)

Date input. Collects a date from a year down to a second (default day), between min and max.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `default`, `disabled`, `instructions`, `max`, `messages`, `min`, `optOut`, `optional`, `placeholder`, `precision`, `prompt`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [optOut](expressions.md#optout).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/date.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/date.ts)

Output schema: [date](outputs/date.json). Cross-field refinements remain normative in the resource module.

- **value**: The submitted date as ISO 8601 text at the element's precision, without a time zone, or null. Example: `visited.value`.

- **optOut**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `visited.optOut`.

- **answered**: An answer or an opt-out was submitted. Example: `visited.answered`.

- **presented**: Execution presented this element; false also for an answer recorded by autoSet. Example: `visited.presented`.

## time

[time element guide](elements/time.md)

Time-of-day input with no date, to the hour, minute (default) or second, between min and max.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `default`, `disabled`, `instructions`, `max`, `messages`, `min`, `optOut`, `optional`, `placeholder`, `precision`, `prompt`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [optOut](expressions.md#optout).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/time.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/time.ts)

Output schema: [time](outputs/time.json). Cross-field refinements remain normative in the resource module.

- **value**: The submitted time of day as ISO 8601 text at the element's precision, without a time zone, or null. Example: `woke.value`.

- **optOut**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `woke.optOut`.

- **answered**: An answer or an opt-out was submitted. Example: `woke.answered`.

- **presented**: Execution presented this element; false also for an answer recorded by autoSet. Example: `woke.presented`.

## textList

[textList element guide](elements/textList.md)

Several text answers under one prompt, from minEntries (default 1) to maxEntries entries.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `default`, `disabled`, `format`, `instructions`, `maxEntries`, `maxLength`, `messages`, `minEntries`, `minLength`, `optOut`, `optional`, `pattern`, `placeholder`, `prompt`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [optOut](expressions.md#optout).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/textList.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/text-list.ts)

Output schema: [textList](outputs/textList.json). Cross-field refinements remain normative in the resource module.

- **value**: The answers given, in order, with blanks left out; null before submission or on opt-out. Example: `needs.value`.

- **optOut**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `needs.optOut`.

- **answered**: An answer or an opt-out was submitted. Example: `needs.answered`.

- **presented**: Execution presented this element; false also for an answer recorded by autoSet. Example: `needs.presented`.

## numberList

[numberList element guide](elements/numberList.md)

Several number answers under one prompt, from minEntries (default 1) to maxEntries entries, each between min and max.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `default`, `disabled`, `instructions`, `integer`, `max`, `maxEntries`, `messages`, `min`, `minEntries`, `optOut`, `optional`, `placeholder`, `prompt`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [optOut](expressions.md#optout).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/numberList.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/number-list.ts)

Output schema: [numberList](outputs/numberList.json). Cross-field refinements remain normative in the resource module.

- **value**: The answers given, in order, with blanks left out; null before submission or on opt-out. Integers when integer = true. Example: `ages.value`.

- **optOut**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `ages.optOut`.

- **answered**: An answer or an opt-out was submitted. Example: `ages.answered`.

- **presented**: Execution presented this element; false also for an answer recorded by autoSet. Example: `ages.presented`.

## recording

[recording element guide](elements/recording.md)

Video or audio recording. The answer is `{ id, seconds }`; `audioOnly`, `minSeconds` and `maxSeconds` limit it, and `optOut` offers a way out. A platform that transcribes provides `transcript`.

HCL form: one quoted identifier label.

Fields: `annotations`, `audioOnly`, `instructions`, `maxSeconds`, `messages`, `minSeconds`, `optOut`, `optional`, `prompt`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [optOut](expressions.md#optout), [transcript](expressions.md#transcript).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/recording.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/recording.ts)

Output schema: [recording](outputs/recording.json). Cross-field refinements remain normative in the resource module.

- **value**: The recording as `{ id, seconds }`: a reference the host resolves and the length in seconds; null when nothing was recorded. Example: `Q22.value.seconds`.

- **optOut**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `Q22.optOut`.

- **answered**: An answer or an opt-out was submitted. Example: `Q22.answered`.

- **presented**: Execution presented this element. Example: `Q22.presented`.

- **transcript**: The text of the recording, where the platform transcribes it; null when there is no transcript, or none yet. Example: `Q22.transcript`.

## radio

[radio element guide](elements/radio.md)

Single-select input. Respondent picks one choice from a literal list or an expression.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `choices`, `default`, `disabled`, `instructions`, `messages`, `optional`, `order`, `prompt`, `validation`, `when`.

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

Fields: `annotations`, `autoSet`, `choices`, `default`, `disabled`, `instructions`, `max`, `messages`, `min`, `optional`, `order`, `prompt`, `validation`, `when`.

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

Fields: `annotations`, `autoSet`, `choices`, `default`, `disabled`, `instructions`, `max`, `messages`, `min`, `optional`, `order`, `prompt`, `validation`, `when`.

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

## radioGrid

[radioGrid element guide](elements/radioGrid.md)

Grid of single picks. Each row holds one pick from the columns; columnMin and columnMax bound how many rows pick each column.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `columnMax`, `columnMin`, `columnOrder`, `columns`, `default`, `disabled`, `instructions`, `messages`, `optional`, `prompt`, `rowOrder`, `rows`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [selected](expressions.md#selected), [rows](expressions.md#rows), [columns](expressions.md#columns).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/radioGrid.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/radio-grid.ts)

Output schema: [radioGrid](outputs/radioGrid.json). Cross-field refinements remain normative in the resource module.

- **value**: The picked column value of each row, keyed by row value: `taste.value["sweet"]`. A row left blank on an optional grid is null; the whole value is null before submission. Example: `taste.value["sweet"]`.

- **selected**: The picked column of each row as `{ value, label }`, keyed by row value: `taste.selected["sweet"].label`. A row left blank is null; the whole value is null before submission. Example: `taste.selected["sweet"].label`.

- **rows**: Its rows and row groups in the order written, with their settings. No respondent state. Example: `[for r in taste.rows : r.label]`.

- **columns**: Its columns and column groups in the order written, with their settings. No respondent state. Example: `[for c in taste.columns : c.label]`.

- **answered**: An answer was submitted. Example: `taste.answered`.

- **presented**: Execution presented this element; false also for an answer recorded by autoSet. Example: `taste.presented`.

## checkboxGrid

[checkboxGrid element guide](elements/checkboxGrid.md)

Grid of multiple picks. Each row holds one or more picks from the columns, between min and max; columnMin and columnMax bound how many rows pick each column.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `columnMax`, `columnMin`, `columnOrder`, `columns`, `default`, `disabled`, `instructions`, `max`, `messages`, `min`, `optional`, `prompt`, `rowOrder`, `rows`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [selected](expressions.md#selected), [rows](expressions.md#rows), [columns](expressions.md#columns).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/checkboxGrid.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/checkbox-grid.ts)

Output schema: [checkboxGrid](outputs/checkboxGrid.json). Cross-field refinements remain normative in the resource module.

- **value**: The picked column values of each row in the order picked, keyed by row value: `contains(seen.value["park"], "spring")`. A row left blank on an optional grid is []; the whole value is null before submission. Example: `contains(seen.value["park"], "spring")`.

- **selected**: The picked columns of each row as `{ value, label }` records in the order picked, keyed by row value: `[for c in seen.selected["park"] : c.label]`. The whole value is null before submission. Example: `[for c in seen.selected["park"] : c.label]`.

- **rows**: Its rows and row groups in the order written, with their settings. No respondent state. Example: `[for r in seen.rows : r.label]`.

- **columns**: Its columns and column groups in the order written, with their settings. No respondent state. Example: `[for c in seen.columns : c.label]`.

- **answered**: An answer was submitted. Example: `seen.answered`.

- **presented**: Execution presented this element; false also for an answer recorded by autoSet. Example: `seen.presented`.

## numberGrid

[numberGrid element guide](elements/numberGrid.md)

Grid of numbers. Each cell holds a number, limited by integer, min and max; rowSum and columnSum (a number or an expression) set what rows or columns add up to.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `columnOrder`, `columnSum`, `columns`, `default`, `disabled`, `instructions`, `integer`, `max`, `messages`, `min`, `optOut`, `optional`, `prefix`, `prompt`, `rowOrder`, `rowSum`, `rows`, `suffix`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [optOut](expressions.md#optout), [rows](expressions.md#rows), [columns](expressions.md#columns).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/numberGrid.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/number-grid.ts)

Output schema: [numberGrid](outputs/numberGrid.json). Cross-field refinements remain normative in the resource module.

- **value**: The numbers of each row, keyed by row value: a record keyed by column value (`spend.value["food"]["week"]`), or, without columns, the row's one number (`spend.value["food"]`). A blank cell is null; the whole value is null before submission and on an opt-out. Example: `spend.value["food"]["week"]`.

- **optOut**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `spend.optOut`.

- **answered**: An answer or an opt-out was submitted. Example: `spend.answered`.

- **presented**: Execution presented this element; false also for an answer recorded by autoSet. Example: `spend.presented`.

- **rows**: Its rows and row groups in the order written, with their settings. No respondent state. Example: `[for r in spend.rows : r.label]`.

- **columns**: Its columns and column groups in the order written, with their settings. No respondent state. Example: `[for c in spend.columns : c.label]`.

## textGrid

[textGrid element guide](elements/textGrid.md)

Grid of text. Each cell holds text, limited by minLength, maxLength, format and pattern.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `columnOrder`, `columns`, `default`, `disabled`, `format`, `instructions`, `maxLength`, `messages`, `minLength`, `optOut`, `optional`, `pattern`, `prompt`, `rowOrder`, `rows`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [optOut](expressions.md#optout), [rows](expressions.md#rows), [columns](expressions.md#columns).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/textGrid.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/text-grid.ts)

Output schema: [textGrid](outputs/textGrid.json). Cross-field refinements remain normative in the resource module.

- **value**: The text of each row, keyed by row value: a record keyed by column value (`contacts.value["first"]["email"]`), or, without columns, the row's one text (`contacts.value["first"]`). A blank cell is null; the whole value is null before submission and on an opt-out. Example: `contacts.value["first"]["email"]`.

- **optOut**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `contacts.optOut`.

- **answered**: An answer or an opt-out was submitted. Example: `contacts.answered`.

- **presented**: Execution presented this element; false also for an answer recorded by autoSet. Example: `contacts.presented`.

- **rows**: Its rows and row groups in the order written, with their settings. No respondent state. Example: `[for r in contacts.rows : r.label]`.

- **columns**: Its columns and column groups in the order written, with their settings. No respondent state. Example: `[for c in contacts.columns : c.label]`.

## maxdiff

[maxdiff element guide](elements/maxdiff.md)

One MaxDiff screen. The respondent picks the most and the least of a set of items: `set` holds the current task's rows, `items` the list the design's numbers refer to. Always answered.

HCL form: one quoted identifier label.

Fields: `annotations`, `instructions`, `items`, `leastLabel`, `messages`, `mostLabel`, `prompt`, `set`, `validation`, `when`.

Output members accepted by kind checks: [presented](expressions.md#presented), [answered](expressions.md#answered), [most](expressions.md#most), [least](expressions.md#least).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/maxdiff.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/maxdiff.ts)

Output schema: [maxdiff](outputs/maxdiff.json). Cross-field refinements remain normative in the resource module.

- **most**: The item picked as most on this screen, as `{ value, label }` from `items`; null when the screen was not answered. Example: `priorities.most.label`.

- **least**: The item picked as least on this screen, as `{ value, label }` from `items`; null when the screen was not answered. Example: `priorities.least.label`.

- **answered**: An answer was submitted. Example: `priorities.answered`.

- **presented**: Execution presented this element. Example: `priorities.presented`.

## conjoint

[conjoint element guide](elements/conjoint.md)

One choice-based conjoint screen. The respondent chooses one of the current task's `profiles`, described by `attributes` and their levels, or none when `noneLabel` is given. Always answered.

HCL form: one quoted identifier label.

Fields: `annotations`, `attributes`, `instructions`, `messages`, `noneLabel`, `profiles`, `prompt`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered), [selected](expressions.md#selected), [none](expressions.md#none).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/conjoint.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/conjoint.ts)

Output schema: [conjoint](outputs/conjoint.json). Cross-field refinements remain normative in the resource module.

- **value**: The number the design gives the chosen profile; null when the none option was chosen or the screen was not answered. Example: `preferred.value`.

- **selected**: The chosen profile as a record of attribute name to its level, each `{ value, label }`; null when none was chosen or the screen was not answered. Example: `preferred.selected.brand.label`.

- **none**: The respondent chose the none option. Example: `preferred.none`.

- **answered**: An answer was submitted. Example: `preferred.answered`.

- **presented**: Execution presented this element. Example: `preferred.presented`.

## textHighlight

[textHighlight element guide](elements/textHighlight.md)

Text highlighter. The respondent marks units of a passage with pens: `text` writes each unit as a Markdown link `[phrase](#key)`, `markers` are the pens, `min` and `max` count the units marked.

HCL form: one quoted identifier label.

Fields: `annotations`, `instructions`, `markers`, `max`, `messages`, `min`, `optional`, `prompt`, `text`, `validation`, `when`.

Output members accepted by kind checks: [value](expressions.md#value), [presented](expressions.md#presented), [answered](expressions.md#answered).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/textHighlight.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/text-highlight.ts)

Output schema: [textHighlight](outputs/textHighlight.json). Cross-field refinements remain normative in the resource module.

- **value**: Each unit's key mapped to the value of the marker applied to it, or null for an unmarked unit; null when the question was not answered. Example: `Q20.value.stains`.

- **answered**: An answer was submitted. Example: `Q20.answered`.

- **presented**: Execution presented this element. Example: `Q20.presented`.

## display

[display element guide](elements/display.md)

Shows Markdown `content` and collects nothing. Exposes `.presented`.

HCL form: one quoted identifier label.

Fields: `annotations`, `content`, `when`.

Output members accepted by kind checks: [presented](expressions.md#presented).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/display.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/display.ts)

Output schema: [display](outputs/display.json). Cross-field refinements remain normative in the resource module.

- **presented**: True when the display was shown to the respondent: execution reached it and its `when` held. Example: `intro.presented`.

## param

[param element guide](elements/param.md)

A value supplied from outside before the respondent answers anything. `type` is `text`, `number`, `date` or `time` (`integer = true` on a number); optional `choices` label the values and `default` is used when nothing is supplied. Exposes `.value`, `.supplied` and, with `choices`, `.selected`.

HCL form: one quoted identifier label.

Fields: `annotations`, `choices`, `default`, `integer`, `type`.

Output members accepted by kind checks: [value](expressions.md#value), [selected](expressions.md#selected), [supplied](expressions.md#supplied).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/param.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/param.ts)

Output schema: [param](outputs/param.json). Cross-field refinements remain normative in the resource module.

- **value**: The supplied value, or the `default` when none was supplied; null when neither exists. Example: `region.value == "uk"`.

- **supplied**: True when a value was supplied from outside; false when the `default` was used or nothing arrived. Example: `panelId.supplied`.

- **selected**: The declared choice whose value the param holds, as `{ value, label }`; null when it holds none. Only on a param that declares `choices`. Example: `region.selected.label`.

## var

[var element guide](elements/var.md)

A value worked out by `expression` (a single value, a list or a record). Optional `type` (`text`, `number`, `boolean`, `date` or `time`) is checked against the expression and inferred when left out; optional `choices` label its values. Exposes `.value` and, with `choices`, `.selected`.

HCL form: one quoted identifier label.

Fields: `annotations`, `choices`, `expression`, `type`.

Output members accepted by kind checks: [value](expressions.md#value), [selected](expressions.md#selected).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/var.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/var.ts)

Output schema: [var](outputs/var.json). Cross-field refinements remain normative in the resource module.

- **value**: The value the expression produces: a single value, a list or a record. Its type is the declared `type`, or the expression's own type when `type` is left out. Example: `isAdult.value`.

- **selected**: The declared choice for the value the var holds, as `{ value, label }` (null when it holds none); for a var that holds a list, the declared choices for its values, in list order. Only on a var that declares `choices`. Example: `ageBand.selected.label`.

## terminate

[terminate element guide](elements/terminate.md)

Ends the survey. Optional `outcome` names the outcome it ends with (a reference); without one it ends with the built-in outcome `screenOut`. Optional `when` limits who it ends; optional `message` replaces the outcome's closing message for this exit.

HCL form: one quoted identifier label.

Fields: `annotations`, `message`, `outcome`, `when`.

Output members accepted by kind checks: none.

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/terminate.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/terminate.ts)

Output schema: [terminate](outputs/terminate.json). Cross-field refinements remain normative in the resource module.

## outcome

[outcome element guide](elements/outcome.md)

A way the survey can end: its `disposition` (`complete`, `screenOut` or `overQuota`), a reporting `label` and the closing `message`. Named by `terminate.outcome` and `quota.outcome`; it is not read in expressions. Every survey also has the built-in outcomes `screenOut` and `complete`, which are never declared.

HCL form: one quoted identifier label.

Fields: `annotations`, `disposition`, `label`, `message`.

Output members accepted by kind checks: none.

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/outcome.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/outcome.ts)

Output schema: [outcome](outputs/outcome.json). Cross-field refinements remain normative in the resource module.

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

Rows of reference data, inline (`rows`) or from a stored file (`from = file("brands.csv")`, with `sheet` for a workbook). Optional `columns` declares each column and its type; lookups are then checked against it. Read through `lookup`, `lookupRow`, `lookupRows`, `column` and `rows`; match columns are chosen at the call site.

HCL form: one quoted identifier label.

Fields: `annotations`, `columns`, `from`, `rows`, `sheet`.

Output members accepted by kind checks: none.

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/table.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/table.ts)

Output schema: [table](outputs/table.json). Cross-field refinements remain normative in the resource module.

## custom

[custom element guide](elements/custom.md)

Something no other element describes: a `component` the host renders, given `props` (expressions) and recording the `outputs` it declares as JSON Schema. Later logic reads each declared output by name; reading any other is an error.

HCL form: one quoted identifier label.

Fields: `annotations`, `component`, `instructions`, `messages`, `optional`, `outputs`, `prompt`, `props`, `validation`, `when`.

Output members accepted by kind checks: [presented](expressions.md#presented), [answered](expressions.md#answered).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/custom.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/custom.ts)

Output schema: [custom](outputs/custom.json). Cross-field refinements remain normative in the resource module.

- **answered**: The component returned its outputs and they were accepted: each matched its schema and every `validation` rule held. Example: `Q5.answered`.

- **presented**: Execution presented this element: it was reached and its `when` held. Example: `Q5.presented`.

## skip

[skip element guide](elements/skip.md)

Jumps forward to a later question, display or page (`to`, a reference) when `when` holds; the elements it passes over are shown only when `when` is false.

HCL form: one quoted identifier label.

Fields: `annotations`, `to`, `when`.

Output members accepted by kind checks: none.

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/skip.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/skip.ts)

Output schema: [skip](outputs/skip.json). Cross-field refinements remain normative in the resource module.

## quota

[quota element guide](elements/quota.md)

Named `cell` blocks, each with a `when` and a required `limit`, counting respondents who complete. With an `outcome` (disposition `overQuota`) a respondent who matches a full cell ends with it; without one, `<quota>.<cell>.full` can be read to route. A respondent who matches no cell carries on.

HCL form: one quoted identifier label.

Fields: `annotations`, `outcome`, `when`.

Output members accepted by kind checks: [cells](expressions.md#cells).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/quota.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/quota.ts)

Output schema: [quota](outputs/quota.json). Cross-field refinements remain normative in the resource module.

- **cells**: The names of the cells this respondent matched, as a set: the language states no order. Each cell is also read by name: `<quota>.<cell>.full` is true once that cell has reached its `limit`. The counts themselves are the host's. Example: `contains(gender.cells, "male")`.

## assign

[assign element guide](elements/assign.md)

Gives the respondent one version of a research design held in a `table` (`design`), chosen by least fill, and that version's tasks. Optional `when` limits who is assigned.

HCL form: one quoted identifier label.

Fields: `annotations`, `design`, `when`.

Output members accepted by kind checks: [version](expressions.md#version), [tasks](expressions.md#tasks).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/assign.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/assign.ts)

Output schema: [assign](outputs/assign.json). Cross-field refinements remain normative in the resource module.

- **version**: The version this respondent was given, from the design's `version` column; null when the respondent was not assigned. Example: `claimSets.version`.

- **tasks**: The design's rows for this respondent's version, grouped by task in task order: one list per task, each holding that task's rows. [] when the respondent was not assigned. Example: `claimSets.tasks`.

## forEach

[forEach element guide](elements/forEach.md)

Loop. Repeats its nested body once per item of `over`; its name is the list of passes, each with `item`, `index` and the body's elements.

HCL form: one quoted identifier label.

Fields: `annotations`, `over`.

Output members accepted by kind checks: [item](expressions.md#item), [index](expressions.md#index).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/forEach.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/for-each.ts)

Output schema: [forEach](outputs/forEach.json). Cross-field refinements remain normative in the resource module.

- **item**: The current pass's item from `over`. Only inside the loop's body; elsewhere read a pass by index, such as `brands[0].item`. Example: `brands.item.label`.

- **index**: The current pass's position, from 0. Only inside the loop's body. Example: `brands.index > 0`.

## group

[group element guide](elements/group.md)

Group. Orders and conditions its nested children; optional `randomize` shuffles them without renaming them, and `when` skips them all.

HCL form: one quoted identifier label.

Fields: `annotations`, `randomize`, `when`.

Output members accepted by kind checks: [presented](expressions.md#presented).

Output members with unresolved applicability: none. Acceptance is not a complete runtime answer type; see the linked member contracts.

[Complete normalized schema](schemas/group.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/group.ts)

Output schema: [group](outputs/group.json). Cross-field refinements remain normative in the resource module.

- **presented**: True when execution reached the group and its `when` held, so its children could be shown. Example: `brandBlock.presented`.
