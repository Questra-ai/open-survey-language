# Expression reference — working draft 0.1.0

Generated from the same registries used by verification and editor tooling. Each element kind has a closed set of members: reading any member its kind does not list is an error.

[Specification overview](README.md) · [Expression and scope rules](language.md#expressions-and-references) · [Element reference](README.md#supported-element-types)

## Functions

### min

`min(items: number[] | ...number) -> number`

The smallest of the numbers given, as one list or as separate arguments: `min([4, 2, 9])` and `min(4, 2, 9)` are 2. Each argument is a list or a number: text, true or false, a choice or another value of a known type that is neither is an error.

### max

`max(items: number[] | ...number) -> number`

The largest of the numbers given, as one list or as separate arguments: `max([4, 2, 9])` and `max(4, 2, 9)` are 9. Each argument is a list or a number: text, true or false, a choice or another value of a known type that is neither is an error.

### abs

`abs(n: number) -> number`

Absolute value.

### sum

`sum(items: number[] | ...number) -> number`

The sum of the numbers given, as one list or as separate arguments: `sum([4, 2, 9])` and `sum(4, 2, 9)` are 15. Each argument is a list or a number: text, true or false, a choice or another value of a known type that is neither is an error.

### round

`round(n: number, places?: number) -> number`

`n` rounded to `places` decimal places, or to a whole number when `places` is left out. A half rounds away from zero: `round(2.5)` is 3, `round(-2.5)` is -3 and `round(3.14159, 2)` is 3.14. `places` is a whole number, 0 or more. For a calculated number piped into text: `${round(share.value * 100)}%`.

### length

`length(items: any[]) -> number`

Number of items in the list `items`: `length([4, 7, 9])` is 3, and `length(Q1.value)` is the number of items in the list `Q1.value`. An element is never an argument: its answer is `Q1.value`. `items` is a list: a number, text, true or false, a choice or another value of a known type that is not a list is an error. The matches of a pattern in text are counted with `length(regexall(pattern, text))`.

### contains

`contains(items: T[], value: T) -> boolean`

Whether the list `items` holds `value`, one item: `contains([6, 98], Q1.value)` is true when `Q1.value` is 6 or 98, and `contains(Q2.value, 3)` is true when the list `Q2.value` holds 3. `items` is a list: a number, text, true or false, a choice or another value of a known type that is not a list is an error. `value` is one item: a list there is an error, unless `items` is a list of lists. An element is never an argument: its answer is `Q2.value`. To test several values at once, use `containsAny` or `containsAll`. Whether text holds a piece of text is `regex("@", email.value) != null`.

### containsAny

`containsAny(list: T[], values: T[]) -> boolean`

Whether the list `list` holds at least one item of the list `values`: `containsAny([1, 4], [1, 2, 3])` is true. False when `values` is empty. Both arguments are lists: a number, text, true or false, a choice or another value of a known type that is not a list is an error; whether one value is in a list is `contains(values, value)`. Whether text holds a piece of text is tested with `regex`.

### containsAll

`containsAll(list: T[], values: T[]) -> boolean`

Whether the list `list` holds every item of the list `values`: `containsAll([1, 2, 5], [1, 2])` is true. True when `values` is empty. Both arguments are lists: a number, text, true or false, a choice or another value of a known type that is not a list is an error. Whether text holds a piece of text is tested with `regex`.

### except

`except(items: T[], exclude: T | T[]) -> T[]`

The list `items` without every item equal to `exclude`, which is one value or a list of values: `except([1, 9, 10], [9, 10])` is `[1]` and `except([1, 9], 9)` is `[1]`. On a list of choices, each choice's `value` is compared: `except(Q1.selected, 8)`. `length(except(Q1.value, [9, 10]))` counts the items other than 9 and 10. `items` is a list: a number, text, true or false, a choice or another value of a known type that is not a list is an error.

### top

`top(items: T[], n: number) -> T[]`

The first `n` items of the list `items`, in the order the list holds them (no sorting): `top([5, 2, 8], 2)` is `[5, 2]`. `items` is a list: a number, text, true or false, a choice or another value of a known type that is not a list is an error.

### recode

`recode(items: T[], mapping: { [from]: to }) -> T[]`

Each item of the list `items` mapped through a table of replacements, returning a list of the same length. `mapping` is an object whose keys are the values to replace and whose values are their replacements: `recode([7, 8, 9], { 7: 10, 8: 11 })` is `[10, 11, 9]`. Items not in the mapping pass through unchanged. `items` is a list: a number, text, true or false, a choice or another value of a known type that is not a list is an error.

### shuffle

`shuffle(items: T[]) -> T[]`

The items of the list `items` in a random order drawn for each respondent. Written in a `var`, the order is drawn once, kept when the respondent goes back, and recorded as its `value`. Written in the list of a question or loop, like `order = "shuffle"` on a question, it may be drawn again when the respondent goes back, as the host normally does. `items` is a list: a number, text, true or false, a choice or another value of a known type that is not a list is an error.

### concat

`concat(a: T[] | T, b: T[] | T, ...more: T[] | T) -> T[]`

One list made of the arguments, in order. Each argument is a list, whose items are added, or one item, which is added as it is: `concat([1, 2], 3, [4])` is `[1, 2, 3, 4]`. The result keeps the type of its items, so `concat(brands.choices, [{ value = 99, label = "None of these" }])` is still a list of choices and can be a question's `choices`. `concat` is the only function that joins lists.

### formatList

`formatList(items: any[], conjunction: "and" | "or") -> string`

The items of the list `items` as text a respondent reads, joined by the standard rules of the language the respondent is taking the survey in (`session.locale`): `formatList(["Acme", "Bolt", "Cask"], "and")` reads "Acme, Bolt and Cask" in English and "Acme, Bolt et Cask" in French. The second argument is the keyword `"and"` or `"or"`, not wording: the host writes the conjunction in the respondent's language, so a `${…}` slot that uses `formatList` holds no translatable text and stays the same in every translation. For choices, list their labels: `formatList([for c in Q1.selected : c.label], "and")`. An empty list gives empty text; one item gives that item. `items` is a list: a number, text, true or false, a choice or another value of a known type that is not a list is an error.

### join

`join(items: any[], separator: string) -> string`

The items of the list `items` written as text and joined with `separator`, mechanically: `join([1, 3, 7], "|")` gives `1|3|7`, a code to pass elsewhere. For a list a respondent reads, use `formatList`, which writes it in the respondent's language. `items` is a list: a number, text, true or false, a choice or another value of a known type that is not a list is an error.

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

The first part of `string` that `pattern` matches, searching from the start, or `null` when nothing matches. `pattern` is written in the portable pattern subset that a `pattern` field uses; a literal pattern outside it is a `low` finding. Unlike a `pattern` field, it may match anywhere in `string`: put `^` and `$` in the pattern to match the whole of it. `regex("[0-9]{5}", address.value) != null` tests for five digits in a row, and `regex("@", email.value) != null` tests whether text holds a piece of text, which `contains` does not: it takes a list. It returns one match, never a list: to count matches, such as the words of an answer, write `length(regexall("[^ \t\n\r]+", story.value))`, where `\t`, `\n` and `\r` are the HCL escapes for a tab, a line break and a carriage return, so a word ends at any of them as well as at a space; `length(regex(…))` is an error. Its result is text or null, not true or false: as a condition, compare it with `null`, as above; `!regex(…)`, or `regex(…)` as an operand of `&&` or `||`, the test of a conditional or a `when`, is an error, since `!`, `&&`, `||` and every condition take only true or false.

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

The element's answer or value. An answer is always read through `.value`: the element's name on its own is the element, not its answer, so `Q1 == 1` and `contains(Q1, 1)` are errors.

Kind: property. On: `text`, `number`, `date`, `time`, `textList`, `numberList`, `recording`, `radio`, `checkbox`, `rank`, `radioGrid`, `checkboxGrid`, `numberGrid`, `textGrid`, `conjoint`, `textHighlight`, `param`, `var`, `pick`.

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

**var**: The value the expression produces: a single value, a list or a record. Its type is the declared `type`, or the expression's own type when `type` is left out; null as well when the expression may give null, as from an unanswered question. Example: `isAdult.value`.

**pick**: The items picked for this respondent, as a list even when `count` is 1: each item as `from` holds it. Picked from choices, an item is a choice record, as a `selected` item is (`productPool.value[0].label`); picked from a design's `versions`, it is a version record, `{ version, tasks }`. `[]` when `when` is false. Example: `productPool.value[0].label`.

### presented

Whether the element was shown to the respondent.

Kind: property. On: `text`, `number`, `date`, `time`, `textList`, `numberList`, `recording`, `radio`, `checkbox`, `rank`, `radioGrid`, `checkboxGrid`, `numberGrid`, `textGrid`, `maxdiff`, `conjoint`, `textHighlight`, `aiFollowUp`, `display`, `custom`, `group`.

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

**aiFollowUp**: Execution presented this element. Example: `details.presented`.

**display**: True when the display was shown to the respondent: execution reached it and its `when` held. Example: `intro.presented`.

**custom**: Execution presented this element: it was reached and its `when` held. Example: `Q5.presented`.

**group**: True when execution reached the group and its `when` held, so its children could be shown. Example: `brandBlock.presented`.

### answered

Whether an answer was submitted or a value supplied.

Kind: property. On: `text`, `number`, `date`, `time`, `textList`, `numberList`, `recording`, `radio`, `checkbox`, `rank`, `radioGrid`, `checkboxGrid`, `numberGrid`, `textGrid`, `maxdiff`, `conjoint`, `textHighlight`, `aiFollowUp`, `custom`.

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

**aiFollowUp**: An answer was submitted. Example: `details.answered`.

**custom**: The component returned its outputs and they were accepted: each matched its schema and every `validation` rule held. Example: `Q5.answered`.

### selected

The picked choice or choices as records with their `value` and `label`. On a list, read a field of every record with a `for`: `[for c in Q1.selected : c.label]`.

Kind: property. On: `radio`, `checkbox`, `rank`, `radioGrid`, `checkboxGrid`, `conjoint`, `param`, `var`.

**radio**: The picked choice as `{ value, label, otherText }`, or null. `otherText` is the write-in of an `otherSpecify` choice, else null. Example: `pick.selected.otherText`.

**checkbox**: The picked choices as `{ value, label, otherText }` records in the order picked; [] when unanswered. Each remaining pick is ordered by when it was last made. Example: `pick.selected[0].otherText`.

**rank**: The ranked choices as `{ value, label, otherText }` records in rank order; [] when unanswered. Example: `order.selected[0].label`.

**radioGrid**: The picked column of each row as `{ value, label }`, keyed by row value: `taste.selected["sweet"].label`. A row left blank is null; the whole value is null before submission. Example: `taste.selected["sweet"].label`.

**checkboxGrid**: The picked columns of each row as `{ value, label }` records in the order picked, keyed by row value: `[for c in seen.selected["park"] : c.label]`. The whole value is null before submission. Example: `[for c in seen.selected["park"] : c.label]`.

**conjoint**: The chosen profile as a record of attribute name to its level, each `{ value, label }`; null when none was chosen or the screen was not answered. Example: `preferred.selected.brand.label`.

**param**: The declared choice whose value the param holds, as `{ value, label }`; null when it holds none. Only on a param that declares `choices`. Example: `region.selected.label`.

**var**: The declared choice for the value the var holds, as `{ value, label }` (null when it holds none); for a var that holds a list, the declared choices for its values, in list order. Only on a var that declares `choices`. Example: `ageBand.selected.label`.

### elapsedSeconds

Seconds spent on the page or on the screen showing the element, from render to submission across visits; null when it was not presented or its screen has not been submitted.

Kind: property. On: `page`, `text`, `number`, `date`, `time`, `textList`, `numberList`, `recording`, `radio`, `checkbox`, `rank`, `radioGrid`, `checkboxGrid`, `numberGrid`, `textGrid`, `maxdiff`, `conjoint`, `textHighlight`, `aiFollowUp`, `display`, `custom`.

**page**: Seconds spent on this page from render to submission across visits; null when the page was not presented or has not been submitted. Example: `about.elapsedSeconds`.

**text**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `city.elapsedSeconds`.

**number**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `age.elapsedSeconds`.

**date**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `visited.elapsedSeconds`.

**time**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `woke.elapsedSeconds`.

**textList**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `needs.elapsedSeconds`.

**numberList**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `ages.elapsedSeconds`.

**recording**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `Q22.elapsedSeconds`.

**radio**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `pick.elapsedSeconds`.

**checkbox**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `pick.elapsedSeconds`.

**rank**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `order.elapsedSeconds`.

**radioGrid**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `taste.elapsedSeconds`.

**checkboxGrid**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `seen.elapsedSeconds`.

**numberGrid**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `spend.elapsedSeconds`.

**textGrid**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `contacts.elapsedSeconds`.

**maxdiff**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `priorities.elapsedSeconds`.

**conjoint**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `preferred.elapsedSeconds`.

**textHighlight**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `Q20.elapsedSeconds`.

**aiFollowUp**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `details.elapsedSeconds`.

**display**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `intro.elapsedSeconds`.

**custom**: Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted. Example: `Q5.elapsedSeconds`.

### optOut

Value of the opt-out the respondent ticked, or null. When it is set, `value` is null.

Kind: property. On: `text`, `number`, `date`, `time`, `textList`, `numberList`, `recording`, `numberGrid`, `textGrid`.

**text**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `city.optOut`.

**number**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `age.optOut`.

**date**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `visited.optOut`.

**time**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `woke.optOut`.

**textList**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `needs.optOut`.

**numberList**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `ages.optOut`.

**recording**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `Q22.optOut`.

**numberGrid**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `spend.optOut`.

**textGrid**: Value of the opt-out the respondent ticked, or null. When it is set, `value` is null. Example: `contacts.optOut`.

### prompt

The most recently presented prompt with translations and piping resolved, or null if never shown.

Kind: property. On: `text`, `number`, `date`, `time`, `textList`, `numberList`, `recording`, `radio`, `checkbox`, `rank`, `radioGrid`, `checkboxGrid`, `numberGrid`, `textGrid`, `maxdiff`, `conjoint`, `textHighlight`.

**text**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `city.prompt`.

**number**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `age.prompt`.

**date**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `visited.prompt`.

**time**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `woke.prompt`.

**textList**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `needs.prompt`.

**numberList**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `ages.prompt`.

**recording**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `Q22.prompt`.

**radio**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `pick.prompt`.

**checkbox**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `pick.prompt`.

**rank**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `order.prompt`.

**radioGrid**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `taste.prompt`.

**checkboxGrid**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `seen.prompt`.

**numberGrid**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `spend.prompt`.

**textGrid**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `contacts.prompt`.

**maxdiff**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `priorities.prompt`.

**conjoint**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `preferred.prompt`.

**textHighlight**: The most recently presented prompt with translations and piping resolved, or null if never shown. Example: `Q20.prompt`.

### transcript

The text of the recording, where the platform transcribes it; null when there is no transcript, or none yet.

Kind: property. On: `recording`.

**recording**: The text of the recording, where the platform transcribes it; null when there is no transcript, or none yet. Example: `Q22.transcript`.

### choices

Its choices and groups in the order written, with their settings. No respondent state.

Kind: property. On: `radio`, `checkbox`, `rank`, `choiceList`.

**radio**: Its choices and groups in the order written, with their settings. No respondent state. Example: `pick.choices`.

**checkbox**: Its choices and groups in the order written, with their settings. No respondent state. Example: `pick.choices`.

**rank**: Its choices and groups in the order written, with their settings. No respondent state. Example: `order.choices`.

**choiceList**: Detached unevaluated choice configuration. No respondent state or template evaluation. Example: `dictionary.choices`.

### shown

Its choices in the order this respondent saw them, groups opened in place; [] when it was not presented.

Kind: property. On: `radio`, `checkbox`, `rank`.

**radio**: Its choices in the order this respondent saw them, groups opened in place; [] when it was not presented. Example: `pick.shown`.

**checkbox**: Its choices in the order this respondent saw them, groups opened in place; [] when it was not presented. Example: `pick.shown`.

**rank**: Its choices in the order this respondent saw them, groups opened in place; [] when it was not presented. Example: `order.shown`.

### rows

Its rows and row groups in the order written, with their settings. No respondent state.

Kind: property. On: `radioGrid`, `checkboxGrid`, `numberGrid`, `textGrid`.

**radioGrid**: Its rows and row groups in the order written, with their settings. No respondent state. Example: `[for r in taste.rows : r.label]`.

**checkboxGrid**: Its rows and row groups in the order written, with their settings. No respondent state. Example: `[for r in seen.rows : r.label]`.

**numberGrid**: Its rows and row groups in the order written, with their settings. No respondent state. Example: `[for r in spend.rows : r.label]`.

**textGrid**: Its rows and row groups in the order written, with their settings. No respondent state. Example: `[for r in contacts.rows : r.label]`.

### columns

Its columns and column groups in the order written, with their settings. No respondent state.

Kind: property. On: `radioGrid`, `checkboxGrid`, `numberGrid`, `textGrid`.

**radioGrid**: Its columns and column groups in the order written, with their settings. No respondent state. Example: `[for c in taste.columns : c.label]`.

**checkboxGrid**: Its columns and column groups in the order written, with their settings. No respondent state. Example: `[for c in seen.columns : c.label]`.

**numberGrid**: Its columns and column groups in the order written, with their settings. No respondent state. Example: `[for c in spend.columns : c.label]`.

**textGrid**: Its columns and column groups in the order written, with their settings. No respondent state. Example: `[for c in contacts.columns : c.label]`.

### most

The item picked as most on this screen, as `{ value, label }` from `items`; null when the screen was not answered.

Kind: property. On: `maxdiff`.

**maxdiff**: The item picked as most on this screen, as `{ value, label }` from `items`; null when the screen was not answered. Example: `priorities.most.label`.

### least

The item picked as least on this screen, as `{ value, label }` from `items`; null when the screen was not answered.

Kind: property. On: `maxdiff`.

**maxdiff**: The item picked as least on this screen, as `{ value, label }` from `items`; null when the screen was not answered. Example: `priorities.least.label`.

### none

The respondent chose the none option.

Kind: property. On: `conjoint`.

**conjoint**: The respondent chose the none option. Example: `preferred.none`.

### turns

Follow-ups shown in order, each with its wording and reply (null if unanswered). Empty when none were shown.

Kind: property. On: `aiFollowUp`.

**aiFollowUp**: Follow-ups shown in order, each with its wording and reply (null if unanswered). Empty when none were shown. Example: `details.turns`.

### supplied

True when a value was supplied from outside; false when the `default` was used or nothing arrived.

Kind: property. On: `param`.

**param**: True when a value was supplied from outside; false when the `default` was used or nothing arrived. Example: `panelId.supplied`.

### versions

The research design the table holds, one record per version in the order the versions first appear: `{ version, tasks }`, where `version` is the `version` cell and `tasks` holds that version's rows grouped by task in task order, one list of rows per task. Only on a table whose columns include `version` and `task`; a table that does not declare its columns offers it too. A `pick` gives a respondent one version: `from = claimDesign.versions`.

Kind: property. On: `table`.

**table**: The research design the table holds, one record per version in the order the versions first appear: `{ version, tasks }`, where `version` is the `version` cell and `tasks` holds that version's rows grouped by task in task order, one list of rows per task. Only on a table whose columns include `version` and `task`; a table that does not declare its columns offers it too. A `pick` gives a respondent one version: `from = claimDesign.versions`. Example: `claimDesign.versions`.

### cells

The names of the cells this respondent matched, or the single assigned cell with least fill (empty if none), as a set: the language states no order. Each cell is also read by name: `<quota>.<cell>.full` is true once that cell has reached its `limit`. `<quota>.<cell>.limit` reads the planned integer target. The counts themselves are the host's.

Kind: property. On: `quota`.

**quota**: The names of the cells this respondent matched, or the single assigned cell with least fill (empty if none), as a set: the language states no order. Each cell is also read by name: `<quota>.<cell>.full` is true once that cell has reached its `limit`. `<quota>.<cell>.limit` reads the planned integer target. The counts themselves are the host's. Example: `contains(gender.cells, "male")`.

### item

The current pass's item from `over`. Only inside the loop's body; elsewhere read a pass by index, such as `brands[0].item`.

Kind: property. On: `forEach`.

**forEach**: The current pass's item from `over`. Only inside the loop's body; elsewhere read a pass by index, such as `brands[0].item`. Example: `brands.item.label`.

### index

The current pass's position, from 0. Only inside the loop's body.

Kind: property. On: `forEach`.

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
