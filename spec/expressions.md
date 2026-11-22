# Expression reference — working draft 0.1.0

Generated from the same registries used by verification and editor tooling. Applicability that depends on a binding’s data type is checked by the verifier, rather than inferred solely from its resource kind.

[Specification overview](README.md) · [Expression and scope rules](language.md#expressions-and-references) · [Element reference](README.md#supported-element-types)

## Functions

### min

`min(items: number[] | ...number) -> number`

Smallest of the supplied numbers (array or rest args).

### max

`max(items: number[] | ...number) -> number`

Largest of the supplied numbers (array or rest args).

### abs

`abs(n: number) -> number`

Absolute value.

### sum

`sum(items: number[] | ...number) -> number`

Sum of the supplied numbers (array or rest args).

### length

`length(items: any[]) -> number`

Number of items in an array. On a checkbox / rank binding `length(q)` is the count of selected choices.

### contains

`contains(items: T[], value: T) -> boolean`

Whether `items` contains `value`. On checkbox / rank bindings this is the canonical "did the respondent pick this choice" predicate; on radio the normalizer collapses it to `<binding> == <value>`. For multi-value membership write an OR chain (`contains(q, 1) || contains(q, 2) || …`) — there is no `anyContains` sugar.

### except

`except(items: T[], exclude: T | T[]) -> T[]`

Set difference. Returns `items` with every value in `exclude` removed. `exclude` is either a single value or an array of values. Works on raw value arrays (`except(q1, [9, 10])`) and on Choice arrays (`except(q.selected, 8)` filters by `.value`). Use to strip sentinel codes before counting — e.g. `length(except(q1New, [9, 10]))` counts only the real selections, ignoring "Other" (9) and "None of these" (10).

### top

`top(items: T[], n: number) -> T[]`

First `n` items of an already-ranked list (no re-sorting). On `rank` bindings, `top(q, n)` is the first `n` ranked selections. On any array, returns a slice of the first `n` elements.

### recode

`recode(items: T[], mapping: { [from]: to }) -> T[]`

Map each item through a lookup table, returning a new array of the same length. `mapping` is an object literal whose keys are source values and values are the replacements (`recode(q1, { 7: 10, 8: 11 })`). Items not present in the mapping pass through unchanged. Use this for source-to-display value remapping in `orderFrom` / `expression` fields where the prose declares an explicit recode (e.g. "code 7 in q1New maps to choice 10 here, code 8 maps to 11"); replaces JS-arrow `.map(v => v == 7 ? 10 : v == 8 ? 11 : v)` chains.

### shuffle

`shuffle(items: T[]) -> T[]`

Randomized permutation of `items` (per-respondent).

### concat

`concat(a: T[], b: T[] | T) -> T[]`

Concatenate arrays, or append a single value. Extra choices are added this way: `concat(brands.choices, [{ value = 99, label = "None of these" }])`.

### lower

`lower(s: string) -> string`

Lowercase a string. Use inside template substitutions when the prose explicitly asks for an "ALL LOWERCASE" pipe (e.g. `${lower(product.label)}`) so a Title-Case-stored label renders in the requested case without forking the source list. Pure display transform; does not mutate the underlying binding.

### upper

`upper(s: string) -> string`

Uppercase a string. Mirror of `lower` — apply when the prose specifies "ALL CAPS" / "ALL UPPERCASE" for a piped value.

### regex

`regex(pattern: string, string: string) -> string | null`

First substring matched by `pattern` anywhere in `string`, or `null` if none. Host regex (JS `RegExp`); prefer over free `import re`. For a boolean test use `length(regexall(pattern, s)) > 0` or `regex(pattern, s) != null`. Start-anchored checks (Python `re.match`) put `^` in the pattern.

### regexall

`regexall(pattern: string, string: string) -> string[]`

All non-overlapping full-match substrings of `pattern` in `string` (empty array if none). Canonical boolean match test: `length(regexall(pattern, s)) > 0`. Alternative to `import re` / `re.search` / `re.findall`.

### replace

`replace(string: string, pattern: string, replacement: string) -> string`

Replace all matches of regex `pattern` in `string` with `replacement` (JS `$1`-style group refs allowed). Host alternative to `re.sub`.

### year

`year(at?: number) -> number`

Calendar year (four digits). With no argument, the year at evaluation time. With an optional `at` Unix-epoch-seconds timestamp, the year of that instant — e.g. birth-year QC: `abs(year() - e11.value - s2a.value) > 1`.

### month

`month(at?: number) -> number`

Calendar month (1–12). With no argument, the month at evaluation time. With an optional `at` Unix-epoch-seconds timestamp, the month of that instant.

### day

`day(at?: number) -> number`

Day of month (1–31). With no argument, the day at evaluation time. With an optional `at` Unix-epoch-seconds timestamp, the day of that instant.

### file

`file(name: string) -> string`

A file the host stores for this survey, by name. In content it renders as a URL the host supplies — `![Logo](${file("logo.png")})` embeds the file at that place, whatever its type; on `table.from` and `cross.designFile` the host reads the file. The argument is a string literal, so every file name is known before the survey runs. It may hold `${…}` slots only for `<iterator>.value` / `<iterator>.label` of an enclosing `forEach` over a finite static list (`file("pack-${brand.value}.png")`). A name is 1 to 255 characters with no `\` or control character; it may be a path of `/`-separated segments (`file("images/logo.png")`), none of them empty, `.` or `..`.

### lookup

`lookup(table, matchColumn: string, matchValue: any, returnColumn: string) -> scalar | null`

First matching cell on a `table` resource. Finds the first row where `matchColumn == matchValue` and returns `returnColumn`. Use for Excel-style punches: `lookup(brandSegments, "BrandCode", qp3.value, "Luxury")`.

### lookupRow

`lookupRow(table, matchColumn: string, matchValue: any) -> object | null`

First matching row on a `table` as `{ column: value, … }`. Member access works: `lookupRow(brandSegments, "BrandCode", qp3.value).Luxury`.

### lookupRows

`lookupRows(table, matchColumn: string, matchValue: any) -> object[]`

All matching rows on a `table` (sheet order). Prefer over `lookup` / `lookupRow` when keys may collide or the ask is multi-select.

### column

`column(table, columnName: string) -> any[]`

Entire column of a `table` as an array (sheet order). Useful for membership checks and choice-list feeds.

### rows

`rows(table) -> object[]`

Entire `table` as an array of row objects `{ column: value, … }` in sheet order.

## Members

### value

Shared contract (resource-specific contracts below take precedence): The bound value of the resource. On typed inputs and `radio`, `<x>.value` and bare `<x>` are interchangeable; the normalizer collapses them. Available on input bindings (`text` / `number` / `date` / `time` / `textList` / `numberList` / `radio` / `checkbox` / `rank` / `matrix` / `conjoint` / `recording` / `textHighlight`), `var`, and `param`.

Kind: property. Example: `s2.value === 1`.

Resource kinds not ruled out by the registry: text, number, date, time, textList, numberList, recording, radio, checkbox, rank, matrix, conjoint, textHighlight, param, var.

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

**conjoint**: The number the design gives the chosen profile; null when the none option was chosen or the screen was not answered. Example: `preferred.value`.

**textHighlight**: Each unit's key mapped to the value of the marker applied to it, or null for an unmarked unit; null when the question was not answered. Example: `Q20.value.stains`.

**param**: The supplied value, or the `default` when none was supplied; null when neither exists. Example: `region.value == "uk"`.

**var**: The value the expression produces: a single value, a list or a record. Its type is the declared `type`, or the expression's own type when `type` is left out. Example: `isAdult.value`.

### presented

Shared contract (resource-specific contracts below take precedence): True when execution reached this resource (the page rendered, the input was shown, or an external value was received). Used to gate downstream resources on whether an upstream one was visible. Available on runtime-presentable kinds.

Kind: property. Example: `q3.presented`.

Resource kinds not ruled out by the registry: text, number, date, time, textList, numberList, recording, radio, checkbox, rank, matrix, maxdiff, conjoint, textHighlight, display, group.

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

**maxdiff**: Execution presented this element. Example: `priorities.presented`.

**conjoint**: Execution presented this element. Example: `preferred.presented`.

**textHighlight**: Execution presented this element. Example: `Q20.presented`.

**display**: True when the display was shown to the respondent: execution reached it and its `when` held. Example: `intro.presented`.

### answered

Shared contract (resource-specific contracts below take precedence): True when the respondent submitted or supplied a value for this binding (distinct from `.presented`, which is only that the resource ran). Available on input bindings and `param`.

Kind: property. Example: `q1.answered`.

Resource kinds not ruled out by the registry: text, number, date, time, textList, numberList, recording, radio, checkbox, rank, matrix, maxdiff, conjoint, textHighlight.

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

**maxdiff**: An answer was submitted. Example: `priorities.answered`.

**conjoint**: An answer was submitted. Example: `preferred.answered`.

**textHighlight**: An answer was submitted. Example: `Q20.answered`.

### selected

Shared contract (resource-specific contracts below take precedence): The selected Choice for `radio` (a single Choice — `q.selected.label` accesses its label), or `Choice[]` for `checkbox`/`rank` (the array of selected Choices in selection / rank order). Bare member access on the array form (`q.selected.label` for a `checkbox`) is forbidden — use `[for c in q.selected : c.label]` to extract a property from every selected choice. Lookup tables / per-choice attribute bags do not exist; model them as a separate derived `var` whose `choice {}` blocks use `when = contains([...], q.value)` predicates.

Kind: property. Example: `q1.selected.label  // radio — single Choice; for checkbox use [for c in q1.selected : c.label]`.

Resource kinds not ruled out by the registry: metadata, radio, checkbox, rank, matrix, conjoint, param, var, forEach, group.

**radio**: The picked choice as `{ value, label, otherText }`, or null. `otherText` is the write-in of an `otherSpecify` choice, else null. Example: `pick.selected.otherText`.

**checkbox**: The picked choices as `{ value, label, otherText }` records in the order picked; [] when unanswered. Each remaining pick is ordered by when it was last made. Example: `pick.selected[0].otherText`.

**rank**: The ranked choices as `{ value, label, otherText }` records in rank order; [] when unanswered. Example: `order.selected[0].label`.

**conjoint**: The chosen profile as a record of attribute name to its level, each `{ value, label }`; null when none was chosen or the screen was not answered. Example: `preferred.selected.brand.label`.

**param**: The declared choice whose value the param holds, as `{ value, label }`; null when it holds none. Only on a param that declares `choices`. Example: `region.selected.label`.

**var**: The declared choice for the value the var holds, as `{ value, label }` (null when it holds none); for a var that holds a list, the declared choices for its values, in list order. Only on a var that declares `choices`. Example: `ageBand.selected.label`.

### rows

On a `matrix`, the static array of row Choices — `{ value, label, ... }` records sourced directly from the matrix's `rows` ChoiceSource. Carries NO respondent data; this is the static dimension list, not the answers. To read the respondent's answer for a row, index into `<matrix>.value[row.value]` (shape varies by `answer.kind` — scalar `ColValue|null` for `pickOne`, `ColValue[]` for `pickMany`, `Record<colValue, scalar>` for `rate`/`allocate`). Bare member access on the array (`q.rows.value`) is forbidden — use `[for r in q.rows : r.value]` or iterate via `forEach { over = q.rows, as = "row" }`.

Kind: property. Example: `forEach "loop" { over = [for r in q2.rows : r if q2.value[r.value] == 1] as = "row" ... }`.

Resource kinds not ruled out by the registry: matrix.

### cols

On a `matrix`, the static array of column Choices — `{ value, label, ... }` records sourced directly from the matrix's `cols` ChoiceSource. Mirror of `.rows`; carries NO respondent data. Use `[for c in q.cols : c.label]` or iterate via `forEach { over = q.cols, as = "col" }` instead of bare member access on the array.

Kind: property. Example: `[for c in q2.cols : c.label]`.

Resource kinds not ruled out by the registry: matrix.

### answerCount

On a `matrix`, the number of rows (statements) whose selected answer is the given column. Argument is the column code. Contrast with the per-row count `q.row(n).value.length`.

Kind: method. Example: `q1.answerCount("1") < 1`.

Resource kinds not ruled out by the registry: matrix.

### id

Shared contract (resource-specific contracts below take precedence): Stable declared page identity, equal to its name. Use pageName.id in page membership (page = pageName.id).

Kind: property. Example: `intro.id`.

Resource kinds not ruled out by the registry: page.

**page**: Stable declared page identity, equal to its name. Use pageName.id in page membership (page = pageName.id). Example: `intro.id`.

### optOut

Shared contract (resource-specific contracts below take precedence): Value of the opt-out the respondent ticked, or null. When it is set, `value` is null.

Kind: property. Example: `Q22.optOut`.

Resource kinds not ruled out by the registry: text, number, date, time, textList, numberList, recording.

**text**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `city.optOut`.

**number**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `age.optOut`.

**date**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `visited.optOut`.

**time**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `woke.optOut`.

**textList**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `needs.optOut`.

**numberList**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `ages.optOut`.

**recording**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `Q22.optOut`.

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

## Session fields

### device_type

`session.device_type -> string`

Device class: 'desktop' / 'tablet' / 'mobile', at session init.

### browser

`session.browser -> string`

Browser family at session init — e.g. 'Chrome', 'Safari', 'Firefox'.

### os

`session.os -> string`

Operating system family at session init — e.g. 'iOS', 'macOS', 'Windows'.
