# Resource catalog — working draft 0.1.0

[Specification overview](README.md) · [Shared language rules](language.md) · [Element reference](README.md#supported-element-types)

Generated from the canonical resource registry. Every current resource kind is included. Each linked JSON Schema describes the normalized IR, including nested types, required fields, bounds and defaults. HCL uses the listed attributes plus kind-specific blocks described in the specification. JSON Schema cannot express every semantic refinement; resource validators and verifier rules remain part of the normative contract.

## page

[page element guide](elements/page.md)

One screen. Its elements are nested inside it and keep their own names; optional `minSeconds`, `allowBack` and `when`. Exposes `.elapsedSeconds`.

HCL form: one quoted identifier label.

Fields: `allowBack`, `annotations`, `minSeconds`, `when`.

Output members: [elapsedSeconds](expressions.md#elapsedseconds). Reading any other member is an error.

[Complete normalized schema](schemas/page.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/page.ts)

Output schema: [page](outputs/page.json). Cross-field refinements remain normative in the resource module.

- **elapsedSeconds**: Seconds spent on this page from render to submission across visits; null when the page was not presented or has not been submitted. Example: `about.elapsedSeconds`.

## metadata

[metadata element guide](elements/metadata.md)

Survey envelope: name, source locale, optional `progressBar` (`true`, `false`, or `{ position = "top" | "bottom", showPercentage = true | false }`), optional `allowBack` (`true` or `false`), and `defaultOutcomes`, the wording of the built-in outcomes `screenOut`, `complete` and `overQuota`. Each outcome takes an optional `label`, plain text that is not translated, and an optional `message`, content that is translated; an exit whose disposition it is closes with that message when neither the exit nor a declared outcome it ends with has one.

HCL form: anonymous block.

Fields: `allowBack`, `annotations`, `defaultOutcomes`, `locale`, `name`, `progressBar`.

Output members: none. Reading any other member is an error.

[Complete normalized schema](schemas/metadata.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/metadata.ts)

## text

[text element guide](elements/text.md)

Text input. Collects a string, limited by minLength, maxLength, format and pattern.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `confirmation`, `default`, `disabled`, `format`, `instructions`, `maxLength`, `messages`, `minLength`, `optOut`, `optional`, `pattern`, `placeholder`, `prompt`, `validation`, `when`.

Output members: [value](expressions.md#value), [optOut](expressions.md#optout), [prompt](expressions.md#prompt), [answered](expressions.md#answered), [presented](expressions.md#presented), [elapsedSeconds](expressions.md#elapsedseconds). Reading any other member is an error.

[Complete normalized schema](schemas/text.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/text.ts)

Output schema: [text](outputs/text.json). Cross-field refinements remain normative in the resource module.

- **value**: The submitted text, or null. Example: `city.value`.

- **optOut**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `city.optOut`.

- **prompt**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `city.prompt`.

- **answered**: An answer or an opt-out was submitted. Example: `city.answered`.

- **presented**: Execution presented this element; false also for an answer recorded by autoSet. Example: `city.presented`.

- **elapsedSeconds**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `city.elapsedSeconds`.

## number

[number element guide](elements/number.md)

Number input. Collects a number, whole when integer = true, between min and max.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `confirmation`, `default`, `disabled`, `instructions`, `integer`, `max`, `messages`, `min`, `optOut`, `optional`, `placeholder`, `prefix`, `prompt`, `suffix`, `validation`, `when`.

Output members: [value](expressions.md#value), [optOut](expressions.md#optout), [prompt](expressions.md#prompt), [answered](expressions.md#answered), [presented](expressions.md#presented), [elapsedSeconds](expressions.md#elapsedseconds). Reading any other member is an error.

[Complete normalized schema](schemas/number.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/number.ts)

Output schema: [number](outputs/number.json). Cross-field refinements remain normative in the resource module.

- **value**: The submitted number, or null. An integer when integer = true. Example: `age.value`.

- **optOut**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `age.optOut`.

- **prompt**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `age.prompt`.

- **answered**: An answer or an opt-out was submitted. Example: `age.answered`.

- **presented**: Execution presented this element; false also for an answer recorded by autoSet. Example: `age.presented`.

- **elapsedSeconds**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `age.elapsedSeconds`.

## date

[date element guide](elements/date.md)

Date input. Collects a date from a year down to a second (default day), between min and max.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `confirmation`, `default`, `disabled`, `instructions`, `max`, `messages`, `min`, `optOut`, `optional`, `placeholder`, `precision`, `prompt`, `validation`, `when`.

Output members: [value](expressions.md#value), [optOut](expressions.md#optout), [prompt](expressions.md#prompt), [answered](expressions.md#answered), [presented](expressions.md#presented), [elapsedSeconds](expressions.md#elapsedseconds). Reading any other member is an error.

[Complete normalized schema](schemas/date.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/date.ts)

Output schema: [date](outputs/date.json). Cross-field refinements remain normative in the resource module.

- **value**: The submitted date as ISO 8601 text at the element's precision, without a time zone, or null. Example: `visited.value`.

- **optOut**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `visited.optOut`.

- **prompt**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `visited.prompt`.

- **answered**: An answer or an opt-out was submitted. Example: `visited.answered`.

- **presented**: Execution presented this element; false also for an answer recorded by autoSet. Example: `visited.presented`.

- **elapsedSeconds**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `visited.elapsedSeconds`.

## time

[time element guide](elements/time.md)

Time-of-day input with no date, to the hour, minute (default) or second, between min and max.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `confirmation`, `default`, `disabled`, `instructions`, `max`, `messages`, `min`, `optOut`, `optional`, `placeholder`, `precision`, `prompt`, `validation`, `when`.

Output members: [value](expressions.md#value), [optOut](expressions.md#optout), [prompt](expressions.md#prompt), [answered](expressions.md#answered), [presented](expressions.md#presented), [elapsedSeconds](expressions.md#elapsedseconds). Reading any other member is an error.

[Complete normalized schema](schemas/time.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/time.ts)

Output schema: [time](outputs/time.json). Cross-field refinements remain normative in the resource module.

- **value**: The submitted time of day as ISO 8601 text at the element's precision, without a time zone, or null. Example: `woke.value`.

- **optOut**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `woke.optOut`.

- **prompt**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `woke.prompt`.

- **answered**: An answer or an opt-out was submitted. Example: `woke.answered`.

- **presented**: Execution presented this element; false also for an answer recorded by autoSet. Example: `woke.presented`.

- **elapsedSeconds**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `woke.elapsedSeconds`.

## textList

[textList element guide](elements/textList.md)

Several text answers under one prompt, from minEntries (default 1) to maxEntries entries.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `confirmation`, `default`, `disabled`, `format`, `instructions`, `maxEntries`, `maxLength`, `messages`, `minEntries`, `minLength`, `optOut`, `optional`, `pattern`, `placeholder`, `prompt`, `validation`, `when`.

Output members: [value](expressions.md#value), [optOut](expressions.md#optout), [prompt](expressions.md#prompt), [answered](expressions.md#answered), [presented](expressions.md#presented), [elapsedSeconds](expressions.md#elapsedseconds). Reading any other member is an error.

[Complete normalized schema](schemas/textList.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/text-list.ts)

Output schema: [textList](outputs/textList.json). Cross-field refinements remain normative in the resource module.

- **value**: The answers given, in order, with blanks left out; null before submission or on opt-out. Example: `needs.value`.

- **optOut**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `needs.optOut`.

- **prompt**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `needs.prompt`.

- **answered**: An answer or an opt-out was submitted. Example: `needs.answered`.

- **presented**: Execution presented this element; false also for an answer recorded by autoSet. Example: `needs.presented`.

- **elapsedSeconds**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `needs.elapsedSeconds`.

## numberList

[numberList element guide](elements/numberList.md)

Several number answers under one prompt, from minEntries (default 1) to maxEntries entries, each between min and max.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `confirmation`, `default`, `disabled`, `instructions`, `integer`, `max`, `maxEntries`, `messages`, `min`, `minEntries`, `optOut`, `optional`, `placeholder`, `prompt`, `validation`, `when`.

Output members: [value](expressions.md#value), [optOut](expressions.md#optout), [prompt](expressions.md#prompt), [answered](expressions.md#answered), [presented](expressions.md#presented), [elapsedSeconds](expressions.md#elapsedseconds). Reading any other member is an error.

[Complete normalized schema](schemas/numberList.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/number-list.ts)

Output schema: [numberList](outputs/numberList.json). Cross-field refinements remain normative in the resource module.

- **value**: The answers given, in order, with blanks left out; null before submission or on opt-out. Integers when integer = true. Example: `ages.value`.

- **optOut**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `ages.optOut`.

- **prompt**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `ages.prompt`.

- **answered**: An answer or an opt-out was submitted. Example: `ages.answered`.

- **presented**: Execution presented this element; false also for an answer recorded by autoSet. Example: `ages.presented`.

- **elapsedSeconds**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `ages.elapsedSeconds`.

## recording

[recording element guide](elements/recording.md)

Video or audio recording. The answer is `{ id, seconds }`; `audioOnly`, `minSeconds` and `maxSeconds` limit it, and `optOut` offers a way out. A platform that transcribes provides `transcript`.

HCL form: one quoted identifier label.

Fields: `annotations`, `audioOnly`, `confirmation`, `instructions`, `maxSeconds`, `messages`, `minSeconds`, `optOut`, `optional`, `prompt`, `validation`, `when`.

Output members: [value](expressions.md#value), [optOut](expressions.md#optout), [prompt](expressions.md#prompt), [answered](expressions.md#answered), [presented](expressions.md#presented), [elapsedSeconds](expressions.md#elapsedseconds), [transcript](expressions.md#transcript). Reading any other member is an error.

[Complete normalized schema](schemas/recording.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/recording.ts)

Output schema: [recording](outputs/recording.json). Cross-field refinements remain normative in the resource module.

- **value**: The recording as `{ id, seconds }`: a reference the host resolves and the length in seconds; null when nothing was recorded. Example: `Q22.value.seconds`.

- **optOut**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `Q22.optOut`.

- **prompt**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `Q22.prompt`.

- **answered**: An answer or an opt-out was submitted. Example: `Q22.answered`.

- **presented**: Execution presented this element. Example: `Q22.presented`.

- **elapsedSeconds**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `Q22.elapsedSeconds`.

- **transcript**: The text of the recording, where the platform transcribes it; null when there is no transcript, or none yet. Example: `Q22.transcript`.

## radio

[radio element guide](elements/radio.md)

Single-select input. Respondent picks one choice from a literal list or an expression.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `choices`, `confirmation`, `default`, `disabled`, `instructions`, `messages`, `optional`, `order`, `prompt`, `validation`, `when`.

Output members: [value](expressions.md#value), [selected](expressions.md#selected), [choices](expressions.md#choices), [shown](expressions.md#shown), [prompt](expressions.md#prompt), [answered](expressions.md#answered), [presented](expressions.md#presented), [elapsedSeconds](expressions.md#elapsedseconds). Reading any other member is an error.

[Complete normalized schema](schemas/radio.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/radio.ts)

Output schema: [radio](outputs/radio.json). Cross-field refinements remain normative in the resource module.

- **value**: The picked value, or null. Example: `pick.value`.

- **selected**: The picked choice as `{ value, label, otherText }`, or null. `otherText` is the write-in of an `otherSpecify` choice, else null. Example: `pick.selected.otherText`.

- **choices**: Its choices and groups in the order written, with their settings. No respondent state. Example: `pick.choices`.

- **shown**: Its choices in the order this respondent saw them, groups opened in place; [] when it was not presented. Example: `pick.shown`.

- **prompt**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `pick.prompt`.

- **answered**: An answer was submitted. Example: `pick.answered`.

- **presented**: Execution presented this element; false also permits an auto-set answer. Example: `pick.presented`.

- **elapsedSeconds**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `pick.elapsedSeconds`.

## checkbox

[checkbox element guide](elements/checkbox.md)

Multi-select input. Requires at least one selection by default; optional permits empty selections. Nonempty answers obey min/max.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `choices`, `confirmation`, `default`, `disabled`, `instructions`, `max`, `messages`, `min`, `optional`, `order`, `prompt`, `validation`, `when`.

Output members: [value](expressions.md#value), [selected](expressions.md#selected), [choices](expressions.md#choices), [shown](expressions.md#shown), [prompt](expressions.md#prompt), [answered](expressions.md#answered), [presented](expressions.md#presented), [elapsedSeconds](expressions.md#elapsedseconds). Reading any other member is an error.

[Complete normalized schema](schemas/checkbox.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/checkbox.ts)

Output schema: [checkbox](outputs/checkbox.json). Cross-field refinements remain normative in the resource module.

- **value**: The picked values in the order picked; null before submission, [] for a submitted empty selection on an optional question. Example: `pick.value`.

- **selected**: The picked choices as `{ value, label, otherText }` records in the order picked; [] when unanswered. Each remaining pick is ordered by when it was last made. Example: `pick.selected[0].otherText`.

- **choices**: Its choices and groups in the order written, with their settings. No respondent state. Example: `pick.choices`.

- **shown**: Its choices in the order this respondent saw them, groups opened in place; [] when it was not presented. Example: `pick.shown`.

- **prompt**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `pick.prompt`.

- **answered**: An answer was submitted. Example: `pick.answered`.

- **presented**: Execution presented this element; false also permits an auto-set answer. Example: `pick.presented`.

- **elapsedSeconds**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `pick.elapsedSeconds`.

## rank

[rank element guide](elements/rank.md)

Ranked input. Respondent ranks choices from a literal list or an expression, bounded by min/max.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `choices`, `confirmation`, `default`, `disabled`, `instructions`, `max`, `messages`, `min`, `optional`, `order`, `prompt`, `validation`, `when`.

Output members: [value](expressions.md#value), [selected](expressions.md#selected), [choices](expressions.md#choices), [shown](expressions.md#shown), [prompt](expressions.md#prompt), [answered](expressions.md#answered), [presented](expressions.md#presented), [elapsedSeconds](expressions.md#elapsedseconds). Reading any other member is an error.

[Complete normalized schema](schemas/rank.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/rank.ts)

Output schema: [rank](outputs/rank.json). Cross-field refinements remain normative in the resource module.

- **value**: The ranked values in rank order, or null. Example: `order.value[0]`.

- **selected**: The ranked choices as `{ value, label, otherText }` records in rank order; [] when unanswered. Example: `order.selected[0].label`.

- **choices**: Its choices and groups in the order written, with their settings. No respondent state. Example: `order.choices`.

- **shown**: Its choices in the order this respondent saw them, groups opened in place; [] when it was not presented. Example: `order.shown`.

- **prompt**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `order.prompt`.

- **answered**: An answer was submitted. Example: `order.answered`.

- **presented**: Execution presented this element; false also permits an auto-set answer. Example: `order.presented`.

- **elapsedSeconds**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `order.elapsedSeconds`.

## radioGrid

[radioGrid element guide](elements/radioGrid.md)

Grid of single picks. Each row holds one pick from the columns; columnMin and columnMax bound how many rows pick each column.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `columnMax`, `columnMin`, `columnOrder`, `columns`, `confirmation`, `default`, `disabled`, `instructions`, `messages`, `optional`, `prompt`, `rowOrder`, `rows`, `validation`, `when`.

Output members: [value](expressions.md#value), [selected](expressions.md#selected), [rows](expressions.md#rows), [columns](expressions.md#columns), [prompt](expressions.md#prompt), [answered](expressions.md#answered), [presented](expressions.md#presented), [elapsedSeconds](expressions.md#elapsedseconds). Reading any other member is an error.

[Complete normalized schema](schemas/radioGrid.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/radio-grid.ts)

Output schema: [radioGrid](outputs/radioGrid.json). Cross-field refinements remain normative in the resource module.

- **value**: The picked column value of each row, keyed by row value: `taste.value["sweet"]`. A row left blank on an optional grid is null; the whole value is null before submission. Example: `taste.value["sweet"]`.

- **selected**: The picked column of each row as `{ value, label }`, keyed by row value: `taste.selected["sweet"].label`. A row left blank is null; the whole value is null before submission. Example: `taste.selected["sweet"].label`.

- **rows**: Its rows and row groups in the order written, with their settings. No respondent state. Example: `[for r in taste.rows : r.label]`.

- **columns**: Its columns and column groups in the order written, with their settings. No respondent state. Example: `[for c in taste.columns : c.label]`.

- **prompt**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `taste.prompt`.

- **answered**: An answer was submitted. Example: `taste.answered`.

- **presented**: Execution presented this element; false also for an answer recorded by autoSet. Example: `taste.presented`.

- **elapsedSeconds**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `taste.elapsedSeconds`.

## checkboxGrid

[checkboxGrid element guide](elements/checkboxGrid.md)

Grid of multiple picks. Each row holds one or more picks from the columns, between min and max; columnMin and columnMax bound how many rows pick each column.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `columnMax`, `columnMin`, `columnOrder`, `columns`, `confirmation`, `default`, `disabled`, `instructions`, `max`, `messages`, `min`, `optional`, `prompt`, `rowOrder`, `rows`, `validation`, `when`.

Output members: [value](expressions.md#value), [selected](expressions.md#selected), [rows](expressions.md#rows), [columns](expressions.md#columns), [prompt](expressions.md#prompt), [answered](expressions.md#answered), [presented](expressions.md#presented), [elapsedSeconds](expressions.md#elapsedseconds). Reading any other member is an error.

[Complete normalized schema](schemas/checkboxGrid.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/checkbox-grid.ts)

Output schema: [checkboxGrid](outputs/checkboxGrid.json). Cross-field refinements remain normative in the resource module.

- **value**: The picked column values of each row in the order picked, keyed by row value: `contains(seen.value["park"], "spring")`. A row left blank on an optional grid is []; the whole value is null before submission. Example: `contains(seen.value["park"], "spring")`.

- **selected**: The picked columns of each row as `{ value, label }` records in the order picked, keyed by row value: `[for c in seen.selected["park"] : c.label]`. The whole value is null before submission. Example: `[for c in seen.selected["park"] : c.label]`.

- **rows**: Its rows and row groups in the order written, with their settings. No respondent state. Example: `[for r in seen.rows : r.label]`.

- **columns**: Its columns and column groups in the order written, with their settings. No respondent state. Example: `[for c in seen.columns : c.label]`.

- **prompt**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `seen.prompt`.

- **answered**: An answer was submitted. Example: `seen.answered`.

- **presented**: Execution presented this element; false also for an answer recorded by autoSet. Example: `seen.presented`.

- **elapsedSeconds**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `seen.elapsedSeconds`.

## numberGrid

[numberGrid element guide](elements/numberGrid.md)

Grid of numbers. Each cell holds a number, limited by integer, min and max; rowSum and columnSum (a number or an expression) set what rows or columns add up to.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `columnOrder`, `columnSum`, `columns`, `confirmation`, `default`, `disabled`, `instructions`, `integer`, `max`, `messages`, `min`, `optOut`, `optional`, `prefix`, `prompt`, `rowOrder`, `rowSum`, `rows`, `suffix`, `validation`, `when`.

Output members: [value](expressions.md#value), [optOut](expressions.md#optout), [prompt](expressions.md#prompt), [answered](expressions.md#answered), [presented](expressions.md#presented), [elapsedSeconds](expressions.md#elapsedseconds), [rows](expressions.md#rows), [columns](expressions.md#columns). Reading any other member is an error.

[Complete normalized schema](schemas/numberGrid.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/number-grid.ts)

Output schema: [numberGrid](outputs/numberGrid.json). Cross-field refinements remain normative in the resource module.

- **value**: The numbers of each row, keyed by row value: a record keyed by column value (`spend.value["food"]["week"]`), or, without columns, the row's one number (`spend.value["food"]`). A blank cell is null; the whole value is null before submission and on an opt-out. Example: `spend.value["food"]["week"]`.

- **optOut**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `spend.optOut`.

- **prompt**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `spend.prompt`.

- **answered**: An answer or an opt-out was submitted. Example: `spend.answered`.

- **presented**: Execution presented this element; false also for an answer recorded by autoSet. Example: `spend.presented`.

- **elapsedSeconds**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `spend.elapsedSeconds`.

- **rows**: Its rows and row groups in the order written, with their settings. No respondent state. Example: `[for r in spend.rows : r.label]`.

- **columns**: Its columns and column groups in the order written, with their settings. No respondent state. Example: `[for c in spend.columns : c.label]`.

## textGrid

[textGrid element guide](elements/textGrid.md)

Grid of text. Each cell holds text, limited by minLength, maxLength, format and pattern.

HCL form: one quoted identifier label.

Fields: `annotations`, `autoSet`, `columnOrder`, `columns`, `confirmation`, `default`, `disabled`, `format`, `instructions`, `maxLength`, `messages`, `minLength`, `optOut`, `optional`, `pattern`, `prompt`, `rowOrder`, `rows`, `validation`, `when`.

Output members: [value](expressions.md#value), [optOut](expressions.md#optout), [prompt](expressions.md#prompt), [answered](expressions.md#answered), [presented](expressions.md#presented), [elapsedSeconds](expressions.md#elapsedseconds), [rows](expressions.md#rows), [columns](expressions.md#columns). Reading any other member is an error.

[Complete normalized schema](schemas/textGrid.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/text-grid.ts)

Output schema: [textGrid](outputs/textGrid.json). Cross-field refinements remain normative in the resource module.

- **value**: The text of each row, keyed by row value: a record keyed by column value (`contacts.value["first"]["email"]`), or, without columns, the row's one text (`contacts.value["first"]`). A blank cell is null; the whole value is null before submission and on an opt-out. Example: `contacts.value["first"]["email"]`.

- **optOut**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `contacts.optOut`.

- **prompt**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `contacts.prompt`.

- **answered**: An answer or an opt-out was submitted. Example: `contacts.answered`.

- **presented**: Execution presented this element; false also for an answer recorded by autoSet. Example: `contacts.presented`.

- **elapsedSeconds**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `contacts.elapsedSeconds`.

- **rows**: Its rows and row groups in the order written, with their settings. No respondent state. Example: `[for r in contacts.rows : r.label]`.

- **columns**: Its columns and column groups in the order written, with their settings. No respondent state. Example: `[for c in contacts.columns : c.label]`.

## maxdiff

[maxdiff element guide](elements/maxdiff.md)

One MaxDiff screen. The respondent picks the most and the least of a set of items: `set` holds the current task's rows, `items` the list the design's numbers refer to. Always answered.

HCL form: one quoted identifier label.

Fields: `annotations`, `confirmation`, `instructions`, `items`, `leastLabel`, `messages`, `mostLabel`, `prompt`, `set`, `validation`, `when`.

Output members: [most](expressions.md#most), [least](expressions.md#least), [prompt](expressions.md#prompt), [answered](expressions.md#answered), [presented](expressions.md#presented), [elapsedSeconds](expressions.md#elapsedseconds). Reading any other member is an error.

[Complete normalized schema](schemas/maxdiff.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/maxdiff.ts)

Output schema: [maxdiff](outputs/maxdiff.json). Cross-field refinements remain normative in the resource module.

- **most**: The item picked as most on this screen, as `{ value, label }` from `items`; null when the screen was not answered. Example: `priorities.most.label`.

- **least**: The item picked as least on this screen, as `{ value, label }` from `items`; null when the screen was not answered. Example: `priorities.least.label`.

- **prompt**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `priorities.prompt`.

- **answered**: An answer was submitted. Example: `priorities.answered`.

- **presented**: Execution presented this element. Example: `priorities.presented`.

- **elapsedSeconds**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `priorities.elapsedSeconds`.

## conjoint

[conjoint element guide](elements/conjoint.md)

One choice-based conjoint screen. The respondent chooses one of the current task's `profiles`, described by `attributes` and their levels, or none when `noneLabel` is given. Always answered.

HCL form: one quoted identifier label.

Fields: `annotations`, `attributes`, `confirmation`, `instructions`, `messages`, `noneLabel`, `profiles`, `prompt`, `validation`, `when`.

Output members: [value](expressions.md#value), [selected](expressions.md#selected), [none](expressions.md#none), [prompt](expressions.md#prompt), [answered](expressions.md#answered), [presented](expressions.md#presented), [elapsedSeconds](expressions.md#elapsedseconds). Reading any other member is an error.

[Complete normalized schema](schemas/conjoint.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/conjoint.ts)

Output schema: [conjoint](outputs/conjoint.json). Cross-field refinements remain normative in the resource module.

- **value**: The number the design gives the chosen profile; null when the none option was chosen or the screen was not answered. Example: `preferred.value`.

- **selected**: The chosen profile as a record of attribute name to its level, each `{ value, label }`; null when none was chosen or the screen was not answered. Example: `preferred.selected.brand.label`.

- **none**: The respondent chose the none option. Example: `preferred.none`.

- **prompt**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `preferred.prompt`.

- **answered**: An answer was submitted. Example: `preferred.answered`.

- **presented**: Execution presented this element. Example: `preferred.presented`.

- **elapsedSeconds**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `preferred.elapsedSeconds`.

## textHighlight

[textHighlight element guide](elements/textHighlight.md)

Text highlighter. The respondent marks units of a passage with pens: `text` writes each unit as a Markdown link `[phrase](#key)`, `markers` are the pens, `min` and `max` count the units marked.

HCL form: one quoted identifier label.

Fields: `annotations`, `confirmation`, `instructions`, `markers`, `max`, `messages`, `min`, `optional`, `prompt`, `text`, `validation`, `when`.

Output members: [value](expressions.md#value), [prompt](expressions.md#prompt), [answered](expressions.md#answered), [presented](expressions.md#presented), [elapsedSeconds](expressions.md#elapsedseconds). Reading any other member is an error.

[Complete normalized schema](schemas/textHighlight.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/text-highlight.ts)

Output schema: [textHighlight](outputs/textHighlight.json). Cross-field refinements remain normative in the resource module.

- **value**: Each unit's key mapped to the value of the marker applied to it, or null for an unmarked unit; null when the question was not answered. Example: `Q20.value.stains`.

- **prompt**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `Q20.prompt`.

- **answered**: An answer was submitted. Example: `Q20.answered`.

- **presented**: Execution presented this element. Example: `Q20.presented`.

- **elapsedSeconds**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `Q20.elapsedSeconds`.

## aiFollowUp

[aiFollowUp element guide](elements/aiFollowUp.md)

Asks open-ended follow-ups tailored to a question and answer. An optional objective guides the exchange. maxTurns defaults to one.

HCL form: one quoted identifier label.

Fields: `annotations`, `answer`, `maxTurns`, `objective`, `optional`, `question`, `when`.

Output members: [turns](expressions.md#turns), [answered](expressions.md#answered), [presented](expressions.md#presented), [elapsedSeconds](expressions.md#elapsedseconds). Reading any other member is an error.

[Complete normalized schema](schemas/aiFollowUp.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/ai-follow-up.ts)

Output schema: [aiFollowUp](outputs/aiFollowUp.json). Cross-field refinements remain normative in the resource module.

- **turns**: Follow-ups shown in order, each with its wording and reply (null if unanswered). Empty when none were shown. Example: `details.turns`.

- **answered**: An answer was submitted. Example: `details.answered`.

- **presented**: Execution presented this element. Example: `details.presented`.

- **elapsedSeconds**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `details.elapsedSeconds`.

## display

[display element guide](elements/display.md)

Shows Markdown `content` and collects nothing. Exposes `.presented` and `.elapsedSeconds`.

HCL form: one quoted identifier label.

Fields: `annotations`, `content`, `when`.

Output members: [presented](expressions.md#presented), [elapsedSeconds](expressions.md#elapsedseconds). Reading any other member is an error.

[Complete normalized schema](schemas/display.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/display.ts)

Output schema: [display](outputs/display.json). Cross-field refinements remain normative in the resource module.

- **presented**: True when the display was shown to the respondent: execution reached it and its `when` held. Example: `intro.presented`.

- **elapsedSeconds**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `intro.elapsedSeconds`.

## param

[param element guide](elements/param.md)

A value supplied from outside before the respondent answers anything. `type` is `text`, `number`, `date` or `time` (`integer = true` on a number); optional `choices` label the values and `default` is used when nothing is supplied. Exposes `.value`, `.supplied` and, with `choices`, `.selected`.

HCL form: one quoted identifier label.

Fields: `annotations`, `choices`, `default`, `integer`, `type`.

Output members: [value](expressions.md#value), [supplied](expressions.md#supplied), [selected](expressions.md#selected). Reading any other member is an error.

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

Output members: [value](expressions.md#value), [selected](expressions.md#selected). Reading any other member is an error.

[Complete normalized schema](schemas/var.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/var.ts)

Output schema: [var](outputs/var.json). Cross-field refinements remain normative in the resource module.

- **value**: The value the expression produces: a single value, a list or a record. Its type is the declared `type`, or the expression's own type when `type` is left out; null as well when the expression may give null, as from an unanswered question. Example: `isAdult.value`.

- **selected**: The declared choice for the value the var holds, as `{ value, label }` (null when it holds none); for a var that holds a list, the declared choices for its values, in list order. Only on a var that declares `choices`. Example: `ageBand.selected.label`.

## mark

[mark element guide](elements/mark.md)

Records the respondent’s outcome and continues to the next element. Required `outcome` names a built-in or declared outcome. Optional `when` limits who is marked. The outcome persists across close, resume and ordinary finish, and counts once.

HCL form: one quoted identifier label.

Fields: `annotations`, `outcome`, `when`.

Output members: none. Reading any other member is an error.

[Complete normalized schema](schemas/mark.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/mark.ts)

## terminate

[terminate element guide](elements/terminate.md)

Ends the survey. Optional `outcome` names the outcome it ends with (a reference); without one it ends with the built-in outcome `screenOut`. Optional `when` limits who it ends; optional `message` replaces the outcome's closing message, or the default one in `metadata.defaultOutcomes`, for this exit.

HCL form: one quoted identifier label.

Fields: `annotations`, `message`, `outcome`, `when`.

Output members: none. Reading any other member is an error.

[Complete normalized schema](schemas/terminate.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/terminate.ts)

## outcome

[outcome element guide](elements/outcome.md)

A way the survey can end: its `disposition` (`complete`, `screenOut` or `overQuota`), a reporting `label` and the closing `message`. Named by `mark.outcome`, `terminate.outcome`, `quota.outcome` and a choice's `terminate`; it is not read in expressions. Every survey also has the built-in outcomes `screenOut`, `complete` and `overQuota`, which are never declared; `metadata.defaultOutcomes` gives them their wording.

HCL form: one quoted identifier label.

Fields: `annotations`, `disposition`, `label`, `message`.

Output members: none. Reading any other member is an error.

[Complete normalized schema](schemas/outcome.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/outcome.ts)

## choiceList

[choiceList element guide](elements/choiceList.md)

Reusable list of choices and groups. A question uses it as `choices = <name>.choices`.

HCL form: one quoted identifier label.

Fields: `annotations`, `choices`.

Output members: [choices](expressions.md#choices). Reading any other member is an error.

[Complete normalized schema](schemas/choiceList.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/choice-list.ts)

Output schema: [choiceList](outputs/choiceList.json). Cross-field refinements remain normative in the resource module.

- **choices**: Detached unevaluated choice configuration. No respondent state or template evaluation. Example: `dictionary.choices`.

## table

[table element guide](elements/table.md)

Rows of reference data, inline (`rows`) or from a stored file (`from = file("brands.csv")`, with `sheet` for a workbook). Optional `columns` declares each column and its type; lookups are then checked against it. Read through `lookup`, `lookupRow`, `lookupRows`, `column` and `rows`; match columns are chosen at the call site. A table whose columns include `version` and `task` holds a research design and offers `.versions`, which a `pick` gives from.

HCL form: one quoted identifier label.

Fields: `annotations`, `columns`, `from`, `rows`, `sheet`.

Output members: [versions](expressions.md#versions). Reading any other member is an error.

[Complete normalized schema](schemas/table.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/table.ts)

Output schema: [table](outputs/table.json). Cross-field refinements remain normative in the resource module.

- **versions**: The research design the table holds, one record per version in the order the versions first appear: `{ version, tasks }`, where `version` is the `version` cell and `tasks` holds that version's rows grouped by task in task order, one list of rows per task. Only on a table whose columns include `version` and `task`; a table that does not declare its columns offers it too. A `pick` gives a respondent one version: `from = claimDesign.versions`. Example: `claimDesign.versions`.

## custom

[custom element guide](elements/custom.md)

Something no other element describes: a `component` the host renders, given `props` (expressions) and recording the `outputs` it declares as JSON Schema. Later logic reads each declared output by name; reading any other is an error.

HCL form: one quoted identifier label.

Fields: `annotations`, `component`, `confirmation`, `instructions`, `messages`, `optional`, `outputs`, `prompt`, `props`, `validation`, `when`.

Output members: [answered](expressions.md#answered), [presented](expressions.md#presented), [elapsedSeconds](expressions.md#elapsedseconds). Reading any other member is an error.

[Complete normalized schema](schemas/custom.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/custom.ts)

Output schema: [custom](outputs/custom.json). Cross-field refinements remain normative in the resource module.

- **answered**: The component returned its outputs and they were accepted: each matched its schema and every `validation` rule held. Example: `Q5.answered`.

- **presented**: Execution presented this element: it was reached and its `when` held. Example: `Q5.presented`.

- **elapsedSeconds**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `Q5.elapsedSeconds`.

## skip

[skip element guide](elements/skip.md)

Jumps forward to a later question, display or page (`to`, a reference) when `when` holds; the elements it passes over are shown only when `when` is false.

HCL form: one quoted identifier label.

Fields: `annotations`, `to`, `when`.

Output members: none. Reading any other member is an error.

[Complete normalized schema](schemas/skip.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/skip.ts)

## quota

[quota element guide](elements/quota.md)

Named `cell` blocks, each with a `when` and a required `limit` (a count or a percentage of another cell’s planned `limit`), counting respondents who complete. Optional `period` scopes counts to a calendar day, week, month, quarter or year. With an `outcome` whose disposition is `overQuota` (the built-in `overQuota` or a declared one) a respondent who matches a full cell ends with it; without one, the quota counts but never ends anyone, and `<quota>.<cell>.full` can be read to route. With method = "leastFill", assign one matching positive-limit cell by the lowest fraction of its limit filled. An enforcing quota exits only when every matching cell is full. A respondent who matches no cell carries on.

HCL form: one quoted identifier label.

Fields: `annotations`, `method`, `outcome`, `period`, `when`.

Output members: [cells](expressions.md#cells). Reading any other member is an error.

[Complete normalized schema](schemas/quota.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/quota.ts)

Output schema: [quota](outputs/quota.json). Cross-field refinements remain normative in the resource module.

- **cells**: The names of the cells this respondent matched, or the single assigned cell with least fill (empty if none), as a set: the language states no order. Each cell is also read by name: `<quota>.<cell>.full` is true once that cell has reached its `limit`. `<quota>.<cell>.limit` reads the planned integer target. The counts themselves are the host's. Example: `contains(gender.cells, "male")`.

## pick

[pick element guide](elements/pick.md)

Gives the respondent `count` items (default 1) from the list `from`: a choice list's choices, any list expression, or a design table's `versions`. `method` is `"leastFill"`, the default, which gives the items with the lowest counts by least fill (ties broken at random, an item counted the moment it is given, so respondents who later drop out stay counted and a screen-out releases the item), or `"random"`, a plain draw. Least fill may balance on `balanceOn`, a list of categories asked before the pick. Optional `when` limits who gets a pick. Its `value` is always a list.

HCL form: one quoted identifier label.

Fields: `annotations`, `balanceOn`, `count`, `from`, `method`, `when`.

Output members: [value](expressions.md#value). Reading any other member is an error.

[Complete normalized schema](schemas/pick.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/pick.ts)

Output schema: [pick](outputs/pick.json). Cross-field refinements remain normative in the resource module.

- **value**: The items picked for this respondent, as a list even when `count` is 1: each item as `from` holds it. Picked from choices, an item is a choice record, as a `selected` item is (`productPool.value[0].label`); picked from a design's `versions`, it is a version record, `{ version, tasks }`. `[]` when `when` is false. Example: `productPool.value[0].label`.

## forEach

[forEach element guide](elements/forEach.md)

Loop. Repeats its nested body once per item of `over`; its name is the list of passes, each with `item`, `index` and the body's elements.

HCL form: one quoted identifier label.

Fields: `annotations`, `over`.

Output members: [item](expressions.md#item), [index](expressions.md#index). Reading any other member is an error.

[Complete normalized schema](schemas/forEach.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/for-each.ts)

Output schema: [forEach](outputs/forEach.json). Cross-field refinements remain normative in the resource module.

- **item**: The current pass's item from `over`. Only inside the loop's body; elsewhere read a pass by index, such as `brands[0].item`. Example: `brands.item.label`.

- **index**: The current pass's position, from 0. Only inside the loop's body. Example: `brands.index > 0`.

## group

[group element guide](elements/group.md)

Group. Orders and conditions its nested children; optional `randomize` shuffles them without renaming them, `allowBack` sets back-navigation for its screens, and `when` skips them all.

HCL form: one quoted identifier label.

Fields: `allowBack`, `annotations`, `randomize`, `when`.

Output members: [presented](expressions.md#presented). Reading any other member is an error.

[Complete normalized schema](schemas/group.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/group.ts)

Output schema: [group](outputs/group.json). Cross-field refinements remain normative in the resource module.

- **presented**: True when execution reached the group and its `when` held, so its children could be shown. Example: `brandBlock.presented`.
