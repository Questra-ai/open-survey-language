# Expression reference — working draft 0.1.0

Generated from the same registries used by verification and editor tooling. Applicability that depends on a binding’s data type is checked by the verifier, rather than inferred solely from its resource kind.

[Specification overview](README.md) · [Expression and scope rules](language.md#expressions-and-references) · [Element reference](README.md#supported-element-types)

## Functions

### min

`min(items: number[] | ...number) -> number`

Smallest of the supplied numbers, given as a list or as arguments.

### max

`max(items: number[] | ...number) -> number`

Largest of the supplied numbers, given as a list or as arguments.

### abs

`abs(n: number) -> number`

Absolute value.

### sum

`sum(items: number[] | ...number) -> number`

Sum of the supplied numbers, given as a list or as arguments.

### round

`round(n: number, places?: number) -> number`

`n` rounded to `places` decimal places, or to a whole number when `places` is left out. A half rounds away from zero: `round(2.5)` is 3, `round(-2.5)` is -3 and `round(3.14159, 2)` is 3.14. `places` is a whole number, 0 or more. For a calculated number piped into text: `${round(share.value * 100)}%`.

### length

`length(items: any[]) -> number`

Number of items in a list. `length(Q1.value)` is the number of choices picked on a `checkbox` or ranked on a `rank`. An element is never an argument: its answer is `Q1.value`.

### contains

`contains(items: T[], value: T) -> boolean`

Whether the list `items` contains `value`. `contains(Q1.value, 3)` is true when the respondent picked 3 on a `checkbox` or ranked it on a `rank`; on a `radio`, whose answer is one value, write `Q1.value == 3`. An element is never an argument: its answer is `Q1.value`. To test several values at once, use `containsAny` or `containsAll`.

### containsAny

`containsAny(list: T[], values: T[]) -> boolean`

Whether `list` contains at least one of `values`: `containsAny(Q1.value, [1, 2, 3])` is true when the respondent picked 1, 2 or 3. False when `values` is empty.

### containsAll

`containsAll(list: T[], values: T[]) -> boolean`

Whether `list` contains every one of `values`: `containsAll(Q1.value, [1, 2])` is true when the respondent picked both 1 and 2. True when `values` is empty.

### except

`except(items: T[], exclude: T | T[]) -> T[]`

Set difference. Returns `items` with every value in `exclude` removed. `exclude` is either a single value or an array of values. Works on arrays of values (`except(q1.value, [9, 10])`) and on arrays of choices (`except(q.selected, 8)` compares each choice's `value`). Use it to leave out codes such as "Other" (9) and "None of these" (10) before counting: `length(except(q1.value, [9, 10]))`.

### top

`top(items: T[], n: number) -> T[]`

First `n` items of an already-ranked list (no re-sorting). On a `rank`, `top(q.value, n)` is the first `n` values ranked. On any array, returns a slice of the first `n` elements.

### recode

`recode(items: T[], mapping: { [from]: to }) -> T[]`

Map each item through a table of replacements, returning a new array of the same length. `mapping` is an object whose keys are the values to replace and whose values are their replacements (`recode(q1.value, { 7: 10, 8: 11 })` turns 7 into 10 and 8 into 11). Items not in the mapping pass through unchanged.

### shuffle

`shuffle(items: T[]) -> T[]`

The items in a random order that is stable per respondent: a given `shuffle` gives the same respondent the same order for the whole of their session, so going back a page does not reshuffle, and the order recorded is the order shown. `order = "shuffle"` on a question follows the same rule.

### concat

`concat(a: T[], b: T[] | T, ...more: T[] | T) -> T[]`

One list made of the given lists, in order; an argument that is not a list is added as one item. The result keeps the type of its items, so `concat(brands.choices, [{ value = 99, label = "None of these" }])` is still a list of choices and can be a question's `choices`. `concat` is the only function that joins lists.

### formatList

`formatList(items: any[], conjunction: "and" | "or") -> string`

The items as text a respondent reads, joined by the standard rules of the language the respondent is taking the survey in (`session.locale`): `formatList(["Acme", "Bolt", "Cask"], "and")` reads "Acme, Bolt and Cask" in English and "Acme, Bolt et Cask" in French. The second argument is the keyword `"and"` or `"or"`, not wording: the host writes the conjunction in the respondent's language, so a `${…}` slot that uses `formatList` holds no translatable text and stays the same in every translation. For choices, list their labels: `formatList([for c in Q1.selected : c.label], "and")`. An empty list gives empty text; one item gives that item.

### join

`join(items: any[], separator: string) -> string`

The items written as text and joined with `separator`, mechanically: `join(Q1.value, "|")` gives `1|3|7`, a code to pass elsewhere. For a list a respondent reads, use `formatList`, which writes it in the respondent's language.

### lower

`lower(s: string) -> string`

`s` in lowercase, for showing a stored label in lowercase where a question asks for it (`${lower(product.label)}`). It changes only what is shown, not the value it reads.

### upper

`upper(s: string) -> string`

`s` in uppercase, for showing a stored label in capitals (`${upper(product.label)}`). It changes only what is shown, not the value it reads.

### trim

`trim(text: string) -> string`

`text` without the white space (spaces, tabs and line breaks) at either end: `trim(city.value) == ""` is true for an answer of only spaces.

### regex

`regex(pattern: string, string: string) -> string | null`

The first part of `string` that `pattern` matches, searching from the start, or `null` when nothing matches. `pattern` is written in the portable pattern subset that a `pattern` field uses; a literal pattern outside it is a `low` finding. Unlike a `pattern` field, it may match anywhere in `string`: put `^` and `$` in the pattern to match the whole of it. `regex("[0-9]{5}", address.value) != null` tests for five digits in a row.

### regexall

`regexall(pattern: string, string: string) -> string[]`

Every part of `string` that `pattern` matches, in order and without overlapping, or an empty list. `pattern` is written in the portable pattern subset of a `pattern` field; a literal pattern outside it is a `low` finding. `length(regexall("[0-9]", code.value))` counts the digits.

### replace

`replace(string: string, pattern: string, replacement: string) -> string`

`string` with every part that `pattern` matches, in order and without overlapping, replaced by `replacement`, which is inserted exactly as written. `pattern` is written in the portable pattern subset of a `pattern` field; a literal pattern outside it is a `low` finding. `replace(phone.value, "[^0-9]", "")` keeps only the digits.

### today

`today() -> string`

The current date, as ISO 8601 text at day precision (`2024-05-31`), the form a `date` answer at day precision holds. The host decides the time zone. Dates compare directly (`visited.value <= today()`), and `max = today()` on a `date` rules out the future.

### dateDiff

`dateDiff(a: string, b: string, unit: "years" | "months" | "days") -> integer`

The number of whole `unit`s from date `a` to date `b`, negative when `b` is earlier: `dateDiff(born.value, today(), "years")` is an age, and `dateDiff(lastVisit.value, today(), "months") < 6` means within the last six months. `unit` is the keyword `"years"`, `"months"` or `"days"`. A date is ISO 8601 text, the form a `date` answer and `today()` hold (`2024-05-31`); a part finer than a day is ignored, and a missing month or day counts as the first.

### year

`year(date?: string) -> integer`

The year of `date` (four digits), or of `today()` when `date` is left out: `year(born.value)`. A date is ISO 8601 text, the form a `date` answer and `today()` hold (`2024-05-31`); a part finer than a day is ignored, and a missing month or day counts as the first.

### month

`month(date?: string) -> integer`

The month of `date` (1 to 12), or of `today()` when `date` is left out. A date is ISO 8601 text, the form a `date` answer and `today()` hold (`2024-05-31`); a part finer than a day is ignored, and a missing month or day counts as the first.

### day

`day(date?: string) -> integer`

The day of the month of `date` (1 to 31), or of `today()` when `date` is left out. A date is ISO 8601 text, the form a `date` answer and `today()` hold (`2024-05-31`); a part finer than a day is ignored, and a missing month or day counts as the first.

### file

`file(name: string) -> file`

A file the host stores for this survey, by name. The file is read through a member: `.url`, a URL the host supplies, possibly signed (`![Logo](${file("logo.png").url})` embeds the file at that place, whatever its type); `.text`, its contents as text; or `.json`, its contents parsed into values. A host sets a size limit for reading contents and may refuse a read. A bare `file("name")` is written only as the `from` of a `table`; anywhere else it is a `low` finding. The argument is a string literal, so every file name is known before the survey runs. It may hold `${…}` slots only for `<iterator>.value` / `<iterator>.label` of an enclosing `forEach` over a finite static list (`file("pack-${brand.value}.png").url`). A name is 1 to 255 characters with no `\` or control character; it may be a path of `/`-separated segments (`file("images/logo.png")`), none of them empty, `.` or `..`.

### lookup

`lookup(table, matchColumn: string, matchValue: any, returnColumn: string) -> scalar | null`

One cell of a `table`: in the first row whose `matchColumn` equals `matchValue`, the value of `returnColumn`, or `null` when no row matches. `lookup(brandSegments, "code", brand.value, "segment")`. Column names are quoted text, checked against the table's `columns` when it declares them. This is how a large file, such as a file of respondents, is read: by key.

### lookupRow

`lookupRow(table, matchColumn: string, matchValue: any) -> object | null`

The first row of a `table` whose `matchColumn` equals `matchValue`, as `{ column: value, … }`, or `null`. Read a cell as a member: `lookupRow(customers, "id", customerId.value).segment`.

### lookupRows

`lookupRows(table, matchColumn: string, matchValue: any) -> object[]`

Every row of a `table` whose `matchColumn` equals `matchValue`, in the table's order. Use it instead of `lookup` or `lookupRow` when more than one row may match.

### column

`column(table, columnName: string) -> any[]`

Every value of one column of a `table`, in the table's order. For small reference tables: a host may refuse it on a large file, which is read by key with `lookup`.

### rows

`rows(table) -> object[]`

Every row of a `table` as `{ column: value, … }`, in the table's order. For small reference tables: a host may refuse it on a large file, which is read by key with `lookup`.

## File members

A file, `file("name")`, is read through one of these members.

### file(…).url

A URL the host supplies for the file, possibly signed. For images, video, audio and links in content, and for passing a file to a component.

### file(…).text

The file's contents as text, for piping a passage kept in a file.

### file(…).json

The file's contents parsed into values: lists, records, text, numbers, booleans and null.

## Members

### value

Shared contract (resource-specific contracts below take precedence): The answer or value of the element. An answer is always read through `.value`: the element's name on its own is the element, not its answer, so `Q1 == 1` and `contains(Q1, 1)` are errors. Available on input bindings (`text` / `number` / `date` / `time` / `textList` / `numberList` / `radio` / `checkbox` / `rank` / the grids / `conjoint` / `recording` / `textHighlight`), `var`, and `param`.

Kind: property. Example: `s2.value === 1`.

Resource kinds not ruled out by the registry: text, number, date, time, textList, numberList, recording, radio, checkbox, rank, radioGrid, checkboxGrid, numberGrid, textGrid, conjoint, textHighlight, param, var.

**text**: The submitted text, or null. Example: `city.value`.

**number**: The submitted number, or null. An integer when integer = true. Example: `age.value`.

**date**: The submitted date as ISO 8601 text at the element's precision, without a time zone, or null. Example: `visited.value`.

**time**: The submitted time of day as ISO 8601 text at the element's precision, without a time zone, or null. Example: `woke.value`.

**textList**: The answers given, in order, with blanks left out; null before submission or on opt-out. Example: `needs.value`.

**numberList**: The answers given, in order, with blanks left out; null before submission or on opt-out. Integers when integer = true. Example: `ages.value`.

**recording**: The recording as `{ id, seconds }`: a reference the host resolves and the length in seconds; null when nothing was recorded. Example: `Q22.value.seconds`.

**radio**: The picked value, or null. Example: `pick.value`.

**checkbox**: The picked values in the order picked; null before submission, [] for a submitted empty selection on an optional question. Example: `pick.value`.

**rank**: The ranked values in rank order, or null. Example: `order.value[0]`.

**radioGrid**: The picked column value of each row, keyed by row value: `taste.value["sweet"]`. A row left blank on an optional grid is null; the whole value is null before submission. Example: `taste.value["sweet"]`.

**checkboxGrid**: The picked column values of each row in the order picked, keyed by row value: `contains(seen.value["park"], "spring")`. A row left blank on an optional grid is []; the whole value is null before submission. Example: `contains(seen.value["park"], "spring")`.

**numberGrid**: The numbers of each row, keyed by row value: a record keyed by column value (`spend.value["food"]["week"]`), or, without columns, the row's one number (`spend.value["food"]`). A blank cell is null; the whole value is null before submission and on an opt-out. Example: `spend.value["food"]["week"]`.

**textGrid**: The text of each row, keyed by row value: a record keyed by column value (`contacts.value["first"]["email"]`), or, without columns, the row's one text (`contacts.value["first"]`). A blank cell is null; the whole value is null before submission and on an opt-out. Example: `contacts.value["first"]["email"]`.

**conjoint**: The number the design gives the chosen profile; null when the none option was chosen or the screen was not answered. Example: `preferred.value`.

**textHighlight**: Each unit's key mapped to the value of the marker applied to it, or null for an unmarked unit; null when the question was not answered. Example: `Q20.value.stains`.

**param**: The supplied value, or the `default` when none was supplied; null when neither exists. Example: `region.value == "uk"`.

**var**: The value the expression produces: a single value, a list or a record. Its type is the declared `type`, or the expression's own type when `type` is left out. Example: `isAdult.value`.

### presented

Shared contract (resource-specific contracts below take precedence): True when execution reached this resource (the page rendered, the input was shown, or an external value was received). Used to gate downstream resources on whether an upstream one was visible. Available on runtime-presentable kinds.

Kind: property. Example: `q3.presented`.

Resource kinds not ruled out by the registry: text, number, date, time, textList, numberList, recording, radio, checkbox, rank, radioGrid, checkboxGrid, numberGrid, textGrid, maxdiff, conjoint, textHighlight, display, custom, group.

**text**: Execution presented this element; false also for an answer recorded by autoSet. Example: `city.presented`.

**number**: Execution presented this element; false also for an answer recorded by autoSet. Example: `age.presented`.

**date**: Execution presented this element; false also for an answer recorded by autoSet. Example: `visited.presented`.

**time**: Execution presented this element; false also for an answer recorded by autoSet. Example: `woke.presented`.

**textList**: Execution presented this element; false also for an answer recorded by autoSet. Example: `needs.presented`.

**numberList**: Execution presented this element; false also for an answer recorded by autoSet. Example: `ages.presented`.

**recording**: Execution presented this element. Example: `Q22.presented`.

**radio**: Execution presented this element; false also permits an auto-set answer. Example: `pick.presented`.

**checkbox**: Execution presented this element; false also permits an auto-set answer. Example: `pick.presented`.

**rank**: Execution presented this element; false also permits an auto-set answer. Example: `order.presented`.

**radioGrid**: Execution presented this element; false also for an answer recorded by autoSet. Example: `taste.presented`.

**checkboxGrid**: Execution presented this element; false also for an answer recorded by autoSet. Example: `seen.presented`.

**numberGrid**: Execution presented this element; false also for an answer recorded by autoSet. Example: `spend.presented`.

**textGrid**: Execution presented this element; false also for an answer recorded by autoSet. Example: `contacts.presented`.

**maxdiff**: Execution presented this element. Example: `priorities.presented`.

**conjoint**: Execution presented this element. Example: `preferred.presented`.

**textHighlight**: Execution presented this element. Example: `Q20.presented`.

**display**: True when the display was shown to the respondent: execution reached it and its `when` held. Example: `intro.presented`.

**custom**: Execution presented this element: it was reached and its `when` held. Example: `Q5.presented`.

**group**: True when execution reached the group and its `when` held, so its children could be shown. Example: `brandBlock.presented`.

### answered

Shared contract (resource-specific contracts below take precedence): True when the respondent submitted or supplied a value for this binding (distinct from `.presented`, which is only that the resource ran). Available on input bindings and `param`.

Kind: property. Example: `q1.answered`.

Resource kinds not ruled out by the registry: text, number, date, time, textList, numberList, recording, radio, checkbox, rank, radioGrid, checkboxGrid, numberGrid, textGrid, maxdiff, conjoint, textHighlight, custom.

**text**: An answer or an opt-out was submitted. Example: `city.answered`.

**number**: An answer or an opt-out was submitted. Example: `age.answered`.

**date**: An answer or an opt-out was submitted. Example: `visited.answered`.

**time**: An answer or an opt-out was submitted. Example: `woke.answered`.

**textList**: An answer or an opt-out was submitted. Example: `needs.answered`.

**numberList**: An answer or an opt-out was submitted. Example: `ages.answered`.

**recording**: An answer or an opt-out was submitted. Example: `Q22.answered`.

**radio**: An answer was submitted. Example: `pick.answered`.

**checkbox**: An answer was submitted. Example: `pick.answered`.

**rank**: An answer was submitted. Example: `order.answered`.

**radioGrid**: An answer was submitted. Example: `taste.answered`.

**checkboxGrid**: An answer was submitted. Example: `seen.answered`.

**numberGrid**: An answer or an opt-out was submitted. Example: `spend.answered`.

**textGrid**: An answer or an opt-out was submitted. Example: `contacts.answered`.

**maxdiff**: An answer was submitted. Example: `priorities.answered`.

**conjoint**: An answer was submitted. Example: `preferred.answered`.

**textHighlight**: An answer was submitted. Example: `Q20.answered`.

**custom**: The component returned its outputs and they were accepted: each matched its schema and every `validation` rule held. Example: `Q5.answered`.

### selected

Shared contract (resource-specific contracts below take precedence): The selected Choice for `radio` (a single Choice — `q.selected.label` accesses its label), or `Choice[]` for `checkbox`/`rank` (the array of selected Choices in selection / rank order). Bare member access on the array form (`q.selected.label` for a `checkbox`) is forbidden — use `[for c in q.selected : c.label]` to extract a property from every selected choice. Lookup tables / per-choice attribute bags do not exist; model them as a separate derived `var` whose `choice {}` blocks use `when = contains([...], q.value)` predicates.

Kind: property. Example: `q1.selected.label  // radio — single Choice; for checkbox use [for c in q1.selected : c.label]`.

Resource kinds not ruled out by the registry: radio, checkbox, rank, radioGrid, checkboxGrid, conjoint, param, var.

**radio**: The picked choice as `{ value, label, otherText }`, or null. `otherText` is the write-in of an `otherSpecify` choice, else null. Example: `pick.selected.otherText`.

**checkbox**: The picked choices as `{ value, label, otherText }` records in the order picked; [] when unanswered. Each remaining pick is ordered by when it was last made. Example: `pick.selected[0].otherText`.

**rank**: The ranked choices as `{ value, label, otherText }` records in rank order; [] when unanswered. Example: `order.selected[0].label`.

**radioGrid**: The picked column of each row as `{ value, label }`, keyed by row value: `taste.selected["sweet"].label`. A row left blank is null; the whole value is null before submission. Example: `taste.selected["sweet"].label`.

**checkboxGrid**: The picked columns of each row as `{ value, label }` records in the order picked, keyed by row value: `[for c in seen.selected["park"] : c.label]`. The whole value is null before submission. Example: `[for c in seen.selected["park"] : c.label]`.

**conjoint**: The chosen profile as a record of attribute name to its level, each `{ value, label }`; null when none was chosen or the screen was not answered. Example: `preferred.selected.brand.label`.

**param**: The declared choice whose value the param holds, as `{ value, label }`; null when it holds none. Only on a param that declares `choices`. Example: `region.selected.label`.

**var**: The declared choice for the value the var holds, as `{ value, label }` (null when it holds none); for a var that holds a list, the declared choices for its values, in list order. Only on a var that declares `choices`. Example: `ageBand.selected.label`.

### optOut

Shared contract (resource-specific contracts below take precedence): Value of the opt-out the respondent ticked, or null. When it is set, `value` is null.

Kind: property. Example: `contacts.optOut`.

Resource kinds not ruled out by the registry: text, number, date, time, textList, numberList, recording, numberGrid, textGrid.

**text**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `city.optOut`.

**number**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `age.optOut`.

**date**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `visited.optOut`.

**time**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `woke.optOut`.

**textList**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `needs.optOut`.

**numberList**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `ages.optOut`.

**recording**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `Q22.optOut`.

**numberGrid**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `spend.optOut`.

**textGrid**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `contacts.optOut`.

### transcript

Shared contract (resource-specific contracts below take precedence): The text of the recording, where the platform transcribes it; null when there is no transcript, or none yet.

Kind: property. Example: `Q22.transcript`.

Resource kinds not ruled out by the registry: recording.

**recording**: The text of the recording, where the platform transcribes it; null when there is no transcript, or none yet. Example: `Q22.transcript`.

### choices

Shared contract (resource-specific contracts below take precedence): Detached unevaluated choice configuration. No respondent state or template evaluation.

Kind: property. Example: `dictionary.choices`.

Resource kinds not ruled out by the registry: radio, checkbox, rank, choiceList.

**radio**: Its choices and groups in the order written, with their settings. No respondent state. Example: `pick.choices`.

**checkbox**: Its choices and groups in the order written, with their settings. No respondent state. Example: `pick.choices`.

**rank**: Its choices and groups in the order written, with their settings. No respondent state. Example: `order.choices`.

**choiceList**: Detached unevaluated choice configuration. No respondent state or template evaluation. Example: `dictionary.choices`.

### shown

Shared contract (resource-specific contracts below take precedence): Its choices in the order this respondent saw them, groups opened in place; [] when it was not presented.

Kind: property. Example: `order.shown`.

Resource kinds not ruled out by the registry: radio, checkbox, rank.

**radio**: Its choices in the order this respondent saw them, groups opened in place; [] when it was not presented. Example: `pick.shown`.

**checkbox**: Its choices in the order this respondent saw them, groups opened in place; [] when it was not presented. Example: `pick.shown`.

**rank**: Its choices in the order this respondent saw them, groups opened in place; [] when it was not presented. Example: `order.shown`.

### rows

Shared contract (resource-specific contracts below take precedence): Its rows and row groups in the order written, with their settings. No respondent state.

Kind: property. Example: `[for r in contacts.rows : r.label]`.

Resource kinds not ruled out by the registry: radioGrid, checkboxGrid, numberGrid, textGrid.

**radioGrid**: Its rows and row groups in the order written, with their settings. No respondent state. Example: `[for r in taste.rows : r.label]`.

**checkboxGrid**: Its rows and row groups in the order written, with their settings. No respondent state. Example: `[for r in seen.rows : r.label]`.

**numberGrid**: Its rows and row groups in the order written, with their settings. No respondent state. Example: `[for r in spend.rows : r.label]`.

**textGrid**: Its rows and row groups in the order written, with their settings. No respondent state. Example: `[for r in contacts.rows : r.label]`.

### columns

Shared contract (resource-specific contracts below take precedence): Its columns and column groups in the order written, with their settings. No respondent state.

Kind: property. Example: `[for c in contacts.columns : c.label]`.

Resource kinds not ruled out by the registry: radioGrid, checkboxGrid, numberGrid, textGrid.

**radioGrid**: Its columns and column groups in the order written, with their settings. No respondent state. Example: `[for c in taste.columns : c.label]`.

**checkboxGrid**: Its columns and column groups in the order written, with their settings. No respondent state. Example: `[for c in seen.columns : c.label]`.

**numberGrid**: Its columns and column groups in the order written, with their settings. No respondent state. Example: `[for c in spend.columns : c.label]`.

**textGrid**: Its columns and column groups in the order written, with their settings. No respondent state. Example: `[for c in contacts.columns : c.label]`.

### most

Shared contract (resource-specific contracts below take precedence): The item picked as most on this screen, as `{ value, label }` from `items`; null when the screen was not answered.

Kind: property. Example: `priorities.most.label`.

Resource kinds not ruled out by the registry: maxdiff.

**maxdiff**: The item picked as most on this screen, as `{ value, label }` from `items`; null when the screen was not answered. Example: `priorities.most.label`.

### least

Shared contract (resource-specific contracts below take precedence): The item picked as least on this screen, as `{ value, label }` from `items`; null when the screen was not answered.

Kind: property. Example: `priorities.least.label`.

Resource kinds not ruled out by the registry: maxdiff.

**maxdiff**: The item picked as least on this screen, as `{ value, label }` from `items`; null when the screen was not answered. Example: `priorities.least.label`.

### none

Shared contract (resource-specific contracts below take precedence): The respondent chose the none option.

Kind: property. Example: `preferred.none`.

Resource kinds not ruled out by the registry: conjoint.

**conjoint**: The respondent chose the none option. Example: `preferred.none`.

### supplied

Shared contract (resource-specific contracts below take precedence): True when a value was supplied from outside; false when the `default` was used or nothing arrived.

Kind: property. Example: `panelId.supplied`.

Resource kinds not ruled out by the registry: param.

**param**: True when a value was supplied from outside; false when the `default` was used or nothing arrived. Example: `panelId.supplied`.

### cells

Shared contract (resource-specific contracts below take precedence): The names of the cells this respondent matched, as a set: the language states no order. Each cell is also read by name: `<quota>.<cell>.full` is true once that cell has reached its `limit`. The counts themselves are the host's.

Kind: property. Example: `contains(gender.cells, "male")`.

Resource kinds not ruled out by the registry: quota.

**quota**: The names of the cells this respondent matched, as a set: the language states no order. Each cell is also read by name: `<quota>.<cell>.full` is true once that cell has reached its `limit`. The counts themselves are the host's. Example: `contains(gender.cells, "male")`.

### version

Shared contract (resource-specific contracts below take precedence): The version this respondent was given, from the design's `version` column; null when the respondent was not assigned.

Kind: property. Example: `claimSets.version`.

Resource kinds not ruled out by the registry: assign.

**assign**: The version this respondent was given, from the design's `version` column; null when the respondent was not assigned. Example: `claimSets.version`.

### tasks

Shared contract (resource-specific contracts below take precedence): The design's rows for this respondent's version, grouped by task in task order: one list per task, each holding that task's rows. [] when the respondent was not assigned.

Kind: property. Example: `claimSets.tasks`.

Resource kinds not ruled out by the registry: assign.

**assign**: The design's rows for this respondent's version, grouped by task in task order: one list per task, each holding that task's rows. [] when the respondent was not assigned. Example: `claimSets.tasks`.

### item

Shared contract (resource-specific contracts below take precedence): The current pass's item from `over`. Only inside the loop's body; elsewhere read a pass by index, such as `brands[0].item`.

Kind: property. Example: `brands.item.label`.

Resource kinds not ruled out by the registry: forEach.

**forEach**: The current pass's item from `over`. Only inside the loop's body; elsewhere read a pass by index, such as `brands[0].item`. Example: `brands.item.label`.

### index

Shared contract (resource-specific contracts below take precedence): The current pass's position, from 0. Only inside the loop's body.

Kind: property. Example: `brands.index > 0`.

Resource kinds not ruled out by the registry: forEach.

**forEach**: The current pass's position, from 0. Only inside the loop's body. Example: `brands.index > 0`.

## Session fields

### device.type

`session.device.type -> string`

The kind of device the respondent is using: `"desktop"`, `"tablet"` or `"mobile"`.

### device.os

`session.device.os -> string`

The operating system family of the device, such as `"iOS"`, `"Android"`, `"Windows"` or `"macOS"`.

### device.browser

`session.device.browser -> string`

The browser family, such as `"Chrome"`, `"Safari"`, `"Firefox"` or `"Edge"`.

### locale

`session.locale -> string`

The language the respondent is taking the survey in, as a locale such as `"fr-CA"`: the source locale or one of the survey's translated locales.

### elapsedSeconds

`session.elapsedSeconds -> number`

Seconds since the respondent started the survey, measured by the host and including time away from the screen. A speeder check reads it: `session.elapsedSeconds < 180`.
