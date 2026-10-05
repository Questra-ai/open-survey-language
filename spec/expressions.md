# Expression reference — working draft 0.2.0

Generated from the same registries used by verification and editor tooling. Applicability that depends on a binding’s data type is checked by the verifier, rather than inferred solely from its resource kind.

[Specification overview](README.md) · [Expression and scope rules](language.md#expressions-and-references) · [Element reference](README.md#supported-element-types)

## Functions

### min

`min(items: number[] | ...number) -> number`

Smallest of the supplied numbers (array or rest args). Use `min(q.entryTrace)` for the lowest length sample on an open-end entry trace.

### max

`max(items: number[] | ...number) -> number`

Largest of the supplied numbers (array or rest args). Use `max(q.entryTrace)` for the peak character length on an open-end entry trace.

### abs

`abs(n: number) -> number`

Absolute value.

### sum

`sum(items: number[] | ...number) -> number`

Sum of the supplied numbers (array or rest args).

### length

`length(items: any[]) -> number`

Number of items in an array. On a manyOf / orderOf binding `length(q)` is the count of selected choices.

### contains

`contains(items: T[], value: T) -> boolean`

Whether `items` contains `value`. On manyOf / orderOf bindings this is the canonical "did the respondent pick this choice" predicate; on oneOf the normalizer collapses it to `<binding> == <value>`. For multi-value membership write an OR chain (`contains(q, 1) || contains(q, 2) || …`) — there is no `anyContains` sugar.

### except

`except(items: T[], exclude: T | T[]) -> T[]`

Set difference. Returns `items` with every value in `exclude` removed. `exclude` is either a single value or an array of values. Works on raw value arrays (`except(q1, [9, 10])`) and on Choice arrays (`except(q.selected, 8)` filters by `.value`). Use to strip sentinel codes before counting — e.g. `length(except(q1New, [9, 10]))` counts only the real selections, ignoring "Other" (9) and "None of these" (10).

### top

`top(items: T[], n: number) -> T[]`

First `n` items of an already-ranked list (no re-sorting). On `orderOf` bindings, `top(q, n)` is the first `n` ranked selections. On any array, returns a slice of the first `n` elements.

### recode

`recode(items: T[], mapping: { [from]: to }) -> T[]`

Map each item through a lookup table, returning a new array of the same length. `mapping` is an object literal whose keys are source values and values are the replacements (`recode(q1, { 7: 10, 8: 11 })`). Items not present in the mapping pass through unchanged. Use this for source-to-display value remapping in `orderFrom` / `expression` fields where the prose declares an explicit recode (e.g. "code 7 in q1New maps to choice 10 here, code 8 maps to 11"); replaces JS-arrow `.map(v => v == 7 ? 10 : v == 8 ? 11 : v)` chains.

### shuffle

`shuffle(items: T[]) -> T[]`

Randomized permutation of `items` (per-respondent).

### flatten

`flatten(items: T[][]) -> T[]`

Collapse a length-N array of length-M arrays into a single length-(N*M) array, preserving order. Canonical use is to flatten a single-round `sample` / `cross` assignment (where `<name>.assigned` is `T[][]` of shape `[1][pickN]`) into a flat `T[]` for storage in a `compute` — e.g. `compute "q0A" { type = "array", expression = flatten(productCells.assigned) }`. For multi-round selections, prefer wrapping the per-screen ask in a `forEach` over `<name>.assigned` so the per-iteration `T[]` is the loop binding directly.

### concat

`concat(a: T[], b: T[] | T) -> T[]`

Concatenate arrays (or append a single value). Prefer `append` / `extend` in `function` bodies for clearer intent.

### append

`append(arr: T[], item: T) -> T[]`

Return a new array with `item` appended. Preferred accumulate form in `function` bodies: `set { codes = append(codes, x) }`.

### extend

`extend(arr: T[], items: T[]) -> T[]`

Return a new array with all elements of `items` appended. Prefer over `concat` when both arguments are arrays.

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

### now

`now() -> number`

Current Unix epoch seconds at expression evaluation time. Use with `session.survey_started_at` for elapsed-time checks, e.g. `now() - session.survey_started_at < 180`.

### year

`year(at?: number) -> number`

Calendar year (four digits). With no argument, the year at evaluation time. With an optional `at` Unix-epoch-seconds timestamp (from `now()`), the year of that instant — e.g. birth-year QC: `abs(year() - e11.value - s2a.value) > 1`.

### month

`month(at?: number) -> number`

Calendar month (1–12). With no argument, the month at evaluation time. With an optional `at` Unix-epoch-seconds timestamp (from `now()`), the month of that instant.

### day

`day(at?: number) -> number`

Day of month (1–31). With no argument, the day at evaluation time. With an optional `at` Unix-epoch-seconds timestamp (from `now()`), the day of that instant.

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

Legacy/default contract (resource-specific contracts below take precedence): The bound value of the resource. On `scalar` / `oneOf` inputs, `<x>.value` and bare `<x>` are interchangeable; the normalizer collapses them. On `videoResponse`, `.value` is the platform recording identifier (string). On `textHighlight`, `.value` is `{ [unitKey]: markerValue }` for highlighted units (1-based word index when `tokens.kind = "text"`, else choice values). Available on input bindings (`scalar` / `oneOf` / `manyOf` / `orderOf` / `matrix` / `cardSort` / `maxdiffPick` / `conjointPick` / `videoResponse` / `textHighlight`), `compute`, and `receive`.

Kind: property. Example: `s2.value === 1`.

Resource kinds not ruled out by the registry: scalar, videoResponse, oneOf, manyOf, orderOf, matrix, cardSort, maxdiffPick, conjointPick, textHighlight, receive, compute.

**oneOf**: Submitted typed value or null. Example: `pick.value`.

**manyOf**: Submitted typed choice values in selection order; null before submission or on opt-out, [] for a submitted empty selection on an optional question. Example: `pick.value`.

### presented

Legacy/default contract (resource-specific contracts below take precedence): True when execution reached this resource (the page rendered, the input was shown, or an external value was received). Used to gate downstream resources on whether an upstream one was visible. Available on runtime-presentable kinds.

Kind: property. Example: `q3.presented`.

Resource kinds not ruled out by the registry: scalar, videoResponse, oneOf, manyOf, orderOf, matrix, cardSort, maxdiffPick, conjointPick, textHighlight, present, receive, terminate, goto, forEach, group.

**oneOf**: Execution presented this resource. Example: `pick.presented`.

**manyOf**: Execution presented this resource; false also permits an auto-set answer. Example: `pick.presented`.

### answered

Legacy/default contract (resource-specific contracts below take precedence): True when the respondent submitted or supplied a value for this binding (distinct from `.presented`, which is only that the resource ran). Available on input bindings and `receive`.

Kind: property. Example: `q1.answered`.

Resource kinds not ruled out by the registry: scalar, videoResponse, oneOf, manyOf, orderOf, matrix, cardSort, maxdiffPick, conjointPick, textHighlight, receive.

**oneOf**: A choice or explicit opt-out was submitted. Example: `pick.answered`.

**manyOf**: An array (including empty) or explicit opt-out was submitted. Example: `pick.answered`.

### entryTrace

Legacy/default contract (resource-specific contracts below take precedence): On a supported choice `otherSpecify` follow-up with `entryTrace` enabled (scalar tracing is retired): ordered samples of character length taken while the respondent typed (`number[]`). Peak / max is derived with `max(<name>.entryTrace)` when a separate peak field is required — there is no first-class peak member.

Kind: property. Example: `max(qc1.entryTrace)`.

Resource kinds not ruled out by the registry: metadata, image, video, audio, file, videoResponse, oneOf, orderOf, matrix, cardSort, maxdiffPick, conjointPick, textHighlight, present, receive, compute, function, terminate, terminationReason, table, goto, quota, sample, cross, forEach, group.

**oneOf**: Character-length samples; null when disabled, empty before sampling. Example: `pick.entryTrace`.

### selected

Legacy/default contract (resource-specific contracts below take precedence): The selected Choice for `oneOf`/`scalar` (a single Choice — `q.selected.label` accesses its label), or `Choice[]` for `manyOf`/`orderOf` (the array of selected Choices in selection / rank order). Bare member access on the array form (`q.selected.label` for a `manyOf`) is forbidden — use `[for c in q.selected : c.label]` to extract a property from every selected choice. Lookup tables / per-choice attribute bags do not exist; model them as a separate derived `compute` whose `choice {}` blocks use `when = contains([...], q.value)` predicates.

Kind: property. Example: `q1.selected.label  // oneOf — single Choice; for manyOf use [for c in q1.selected : c.label]`.

Resource kinds not ruled out by the registry: metadata, image, video, audio, file, scalar, videoResponse, oneOf, manyOf, orderOf, matrix, cardSort, maxdiffPick, conjointPick, textHighlight, present, receive, compute, function, terminate, terminationReason, table, goto, quota, sample, cross, forEach, group.

**oneOf**: Nullable submitted value/resolved-label snapshot; configuration is separate. Example: `pick.selected.label`.

**manyOf**: Clean submitted value/resolved-label records in value order, with per-choice nullable otherText and entryTrace; [] when unanswered or opted out. No choice configuration. Example: `pick.selected[0].otherText`.

### assigned

The per-respondent assignment produced by a `sample` or `cross` resource. For sample the shape is `T[rounds][pickN]`; for cross it is `Tuple[tasksPerVersion][conceptsPerTask]`. The canonical iterator for `forEach` — wrap your per-screen ask (`maxdiffPick`, `conjointPick`, or any `oneOf` / etc.) in `forEach { over = <name>.assigned, as = "..." }` so the loop runs once per round and the inner ask sees the per-iteration `T[]`.

Kind: property. Example: `forEach "claimsLoop" { over = claimSets.assigned, as = "claim"; maxdiffPick "q1" { items = claim, ... } }`.

Resource kinds not ruled out by the registry: sample, cross.

### most

On a `maxdiffPick` ask, the item the respondent picked as "most" on this screen — a SINGLE entry of the same shape as the entries in the upstream `items` (typically the per-iteration `as` binding of an enclosing `forEach` over `<sample>.assigned`). When the sample's `items` are Choice-like records (`{ value, label, ... }`), `q1.most` is one such record and `q1.most.label` is the picked label. Read inside the body of the enclosing `forEach`. To get the array of picks across all screens from outside the loop, use `[for it in <loopName>.<askName> : it.most]` — returns the per-screen picks as a `T[]` of length `rounds`.

Kind: property. Example: `q1.most.label  // inside the enclosing forEach body`.

Resource kinds not ruled out by the registry: maxdiffPick.

### least

On a `maxdiffPick` ask, the item the respondent picked as "least" on this screen — a SINGLE entry of the same shape as the entries in the upstream `items`. When the sample's `items` are Choice-like records, `q1.least.label` is the picked label. To get the array across all screens from outside the loop, use `[for it in <loopName>.<askName> : it.least]`.

Kind: property. Example: `q1.least.label  // inside the enclosing forEach body`.

Resource kinds not ruled out by the registry: maxdiffPick.

### rows

On a `matrix`, the static array of row Choices — `{ value, label, ... }` records sourced directly from the matrix's `rows` ChoiceSource. Carries NO respondent data; this is the static dimension list, not the answers. To read the respondent's answer for a row, index into `<matrix>.value[row.value]` (shape varies by `answer.kind` — scalar `ColValue|null` for `pickOne`, `ColValue[]` for `pickMany`, `Record<colValue, scalar>` for `rate`/`allocate`). Bare member access on the array (`q.rows.value`) is forbidden — use `[for r in q.rows : r.value]` or iterate via `forEach { over = q.rows, as = "row" }`.

Kind: property. Example: `forEach "loop" { over = [for r in q2.rows : r if q2.value[r.value] == 1] as = "row" ... }`.

Resource kinds not ruled out by the registry: matrix.

### cols

On a `matrix`, the static array of column Choices — `{ value, label, ... }` records sourced directly from the matrix's `cols` ChoiceSource. Mirror of `.rows`; carries NO respondent data. Use `[for c in q.cols : c.label]` or iterate via `forEach { over = q.cols, as = "col" }` instead of bare member access on the array.

Kind: property. Example: `[for c in q2.cols : c.label]`.

Resource kinds not ruled out by the registry: matrix.

### answerCount

On a `matrix`, the number of rows (statements) whose selected answer is the given column — mirrors Qualtrics `SelectedAnswerCount/<col>`. Argument is the column code. Contrast with per-row count `q.row(n).value.length` (Qualtrics `SelectedChoicesCount/<row>`).

Kind: method. Example: `q1.answerCount("1") < 1`.

Resource kinds not ruled out by the registry: matrix.

### cards

On a `cardSort`, the static array of card Choices — `{ value, label, ... }` records sourced from the card sort's `cards` ChoiceSource. Carries NO respondent data; read assignments through `<cardSort>.value[card.value]`.

Kind: property. Example: `[for card in snackSort.cards : card if snackSort.value[card.value] == "healthy"]`.

Resource kinds not ruled out by the registry: cardSort.

### categories

On a `cardSort`, the static array of category Choices — `{ value, label, ... }` records sourced from the card sort's `categories` ChoiceSource. Carries NO respondent data; use it for iteration or labels, not respondent answers.

Kind: property. Example: `[for category in snackSort.categories : category.label]`.

Resource kinds not ruled out by the registry: cardSort.

### tokens

On a `textHighlight`, the tokens axis. When `tokens.kind = "text"`, this is the authored passage object (`{ kind, text, unit? }`) — platforms expand `text` into word units at runtime. When `tokens.kind = "static"`, this is the explicit choice list. Carries NO respondent highlight data; read paints through `<textHighlight>.value[unitKey]`.

Kind: property. Example: `q4.tokens.kind == "text"`.

Resource kinds not ruled out by the registry: textHighlight.

### markers

On a `textHighlight`, the static array of marker pens — `{ value, label, color, ... }` records. Carries NO respondent data; use for iteration or labels. Each marker's `color` is the CSS paint used when that pen is active.

Kind: property. Example: `[for m in q4.markers : m if m.color == "#39B54A"]`.

Resource kinds not ruled out by the registry: textHighlight.

### source

On an asset resource (`image` / `video` / `audio` / `file`), the resolved URI (a `questra://files/{id}`, `https://...`, or `data:...` URL for concrete sources, or the canonical `questra://pending/<name>` placeholder URI for pending sources). Drop into HTML `src` / `href` attributes inside content fields (`<img src="${logo.source}">`).

Kind: property. Example: `<img src="${logo.source}" alt="${logo.alt}">`.

Resource kinds not ruled out by the registry: image, video, audio, file.

### alt

On an asset resource (`image` / `video` / `audio` / `file`), the accessibility text supplied at declaration. Empty string when omitted. Drop into the HTML `alt` attribute alongside `${name.source}`.

Kind: property. Example: `<img src="${logo.source}" alt="${logo.alt}">`.

Resource kinds not ruled out by the registry: image, video, audio, file.

### mimeType

On an asset resource (`image` / `video` / `audio` / `file`), the declared MIME type (e.g. `"image/png"`). Empty string when the source is pending and no MIME was declared. Useful for `<source type="${clip.mimeType}">` inside `<video>` / `<audio>` elements.

Kind: property. Example: `<source src="${clip.source}" type="${clip.mimeType}">`.

Resource kinds not ruled out by the registry: image, video, audio, file.

### width

On an asset resource (typically `image` / `video`), the declared pixel width (or `null` when omitted). Drop into the HTML `width` attribute.

Kind: property. Example: `<img src="${logo.source}" width="${logo.width}">`.

Resource kinds not ruled out by the registry: image, video, audio, file.

### height

On an asset resource (typically `image` / `video`), the declared pixel height (or `null` when omitted). Drop into the HTML `height` attribute.

Kind: property. Example: `<img src="${logo.source}" height="${logo.height}">`.

Resource kinds not ruled out by the registry: image, video, audio, file.

### durationMs

On an asset resource (typically `video` / `audio`), the declared duration in milliseconds (or `null` when omitted).

Kind: property. Example: `<video src="${clip.source}" data-duration="${clip.durationMs}">`.

Resource kinds not ruled out by the registry: image, video, audio, file.

### id

Legacy/default contract (resource-specific contracts below take precedence): Stable declared page identity, equal to its name. Available before any visit; use pageName.id in native page/after relationships. This is not a visit ID.

Kind: property. Example: `intro.id`.

Resource kinds not ruled out by the registry: page.

**page**: Stable declared page identity, equal to its name. Available before any visit; use pageName.id in native page/after relationships. This is not a visit ID. Example: `intro.id`.

### telemetry

Legacy/default contract (resource-specific contracts below take precedence): Server-inferred page turnaround time. elapsedSeconds is number | null: null before a visit, grows from render-packet send until an accepted advancing response, then freezes. Includes network delay and time away; not reading or visibility evidence.

Kind: property. Example: `intro.telemetry.elapsedSeconds`.

Resource kinds not ruled out by the registry: page.

**page**: Server-inferred page turnaround time. elapsedSeconds is number | null: null before a visit, grows from render-packet send until an accepted advancing response, then freezes. Includes network delay and time away; not reading or visibility evidence. Example: `intro.telemetry.elapsedSeconds`.

### otherText

Legacy/default contract (resource-specific contracts below take precedence): Submitted other-specify text, or null.

Kind: property. Example: `pick.otherText`.

Resource kinds not ruled out by the registry: oneOf.

**oneOf**: Submitted other-specify text, or null. Example: `pick.otherText`.

### noAnswer

Legacy/default contract (resource-specific contracts below take precedence): Submitted opt-out code, or null. An explicit opt-out satisfies requiredness and bypasses value predicates and count bounds.

Kind: property. Example: `pick.noAnswer`.

Resource kinds not ruled out by the registry: oneOf, manyOf.

**oneOf**: Submitted opt-out code, or null. Example: `pick.noAnswer`.

**manyOf**: Submitted opt-out code, or null. An explicit opt-out satisfies requiredness and bypasses value predicates and count bounds. Example: `pick.noAnswer`.

### choices

Legacy/default contract (resource-specific contracts below take precedence): Detached unevaluated choice configuration. No respondent state or template evaluation.

Kind: property. Example: `dictionary.choices`.

Resource kinds not ruled out by the registry: choiceList.

**choiceList**: Detached unevaluated choice configuration. No respondent state or template evaluation. Example: `dictionary.choices`.

## Session fields

### device_type

`session.device_type -> string`

Device class: 'desktop' / 'tablet' / 'mobile'. Derived from the user agent at session init.

### user_agent

`session.user_agent -> string`

Raw User-Agent header at session init, untruncated.

### browser

`session.browser -> string`

Browser family at session init — e.g. 'Chrome', 'Safari', 'Firefox'.

### browser_version

`session.browser_version -> string`

Browser version string (semver-shaped) at session init.

### os

`session.os -> string`

Operating system family at session init — e.g. 'iOS', 'macOS', 'Windows'.

### architecture

`session.architecture -> string`

CPU architecture at session init — 'x86_64', 'arm64', etc.

### survey_started_at

`session.survey_started_at -> number`

Unix epoch seconds when the interview started. Pair with `now()` for elapsed-time checks, e.g. `now() - session.survey_started_at < 180`.
