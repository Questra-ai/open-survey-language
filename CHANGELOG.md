# Changelog

## 0.5.2

- A conditional in text guards the pass its branch reads, also with other words
  around it. In `"Before: ${n.index > 0 ? n[n.index - 1].score.value : 0}."` the
  read was reported as an index that can fall outside the list.
- A choice written in both lists a condition chooses between, as in
  `flip ? [never, often] : [often, never]`, is one text to translate. It was
  reported as two texts under one key, and only the first was translated. Two
  different texts under one key are still an error.
- The name a `for` binds before the value is typed as what it is. In
  `[for row, mark in grid.value : row]` the row had the type of its mark, so a
  `var` with `type = "text"` was refused. Over a list it is a whole number.
- `collectExpressionDependencies` no longer takes a function for an element of
  the same name: `year(born.value)` does not depend on a question named `year`.

## 0.5.1

- An element whose kind has a hyphen in it, such as `single-select "Q1" { … }`,
  is now an `unknown-kind` error. It was left out of the survey without a
  finding. No kind has a hyphen, so a survey that gets this error was missing
  that element before.
- A conditional in text shows nothing for a branch that is `null`. In
  `"Paid${late.value ? " late" : null}."` the respondent read "Paidnull."; the
  normalized form is now `Paid%{if late.value} late%{endif}.`, the same as with
  `""`. A `null` in a comparison, in a function's argument or in an expression
  field is held as before.
- The verifier now warns when `contains` looks for a number in a list of
  records with numeric `value` fields. The warning shows how to compare the
  codes explicitly. Existing surveys keep their behavior.

## 0.5.0

- OSL is on npm, as `@questra/osl`: `npm install @questra/osl`. Each release from
  this one on is published there as well as on GitHub.
- The package was named `@questra-ai/osl`. Rename it in your dependencies and
  imports; its entry points are the same. The release tarball is now
  `questra-osl-X.Y.Z.tgz`, and the nightly one `questra-osl-nightly.tgz`.
- The language, its diagnostics and its answers do not change.

## 0.4.1

- A choice or a loop's pass is no longer kept or left out by comparing a value
  with text that has an answer in it. In
  `[for c in trees.choices : c if c.value != "s${Skip.value}"]` and
  `except(trees.choices, ["s${Skip.value}"])` the text was compared as it is
  written, `s${Skip.value}`, which no choice has, so every choice was shown and
  nothing reported it. In a `for`, the comparison is now each choice's `when`.
  `except` is reported to the host as a list that cannot be resolved in
  advance, as it already was with `except(trees.choices, [Skip.value])`, so a
  host that has no other way to build it now says so. The same applies to a
  text with a condition in it (`%{if …}`). Literal text is compared as before,
  and the verifier's findings do not change.

## 0.4.0

- An optional `checkbox` submitted with nothing picked is unanswered: `value` is
  null and `answered` is false. The specification said `value` was `[]` and
  `answered` was true, which made it the one question where leaving it blank
  counted as an answer, so `sports.value == null` missed a respondent who
  continued without a pick. `CheckboxAnswerSchema` and `checkboxAnswerSchemaFor`
  now refuse an empty `value`; a host that records `[]` should record null.
  `selected` is `[]` as before, and `default = []` still starts an optional
  question empty. See [checkbox outputs](spec/elements/checkbox.md#outputs).

## 0.3.4

- Reading a field from a list is now reported wherever the value is known to be
  a list. In `[for d in drinks.value : d.code]`, where `drinks` holds a list of
  lists, each `d` is a list, and so is `task.item` in a `forEach` over
  `[for t in [1, 2] : lookupRows(design, "task", t)]`. Both were accepted
  without a finding. Where the entries of the list have the field, or may have
  it, this is a warning that names the list and says how to read them:
  `d[0].code`, or `[for it in d : it.code]`. Where they do not have it either,
  it is an error, as reading a field a record does not have already was: such a
  read has no value, and a survey with one was accepted before, so correct it
  before updating. `length`, an index, a splat and a nested `for` are read as
  before, and a value that is unknown or may be a record with that field is not
  reported. See [fields of a value](spec/language.md#fields-of-a-value).

## 0.3.3

- A dollar sign directly before a value, or a per cent sign directly before a
  condition, no longer takes the value or the condition with it. In
  `"Cost ${"$"}${price.value}"` and `"${big.value ? "20%" : "10%"} off"` the
  sign was joined to what follows it, which made the escape `$${` or `%%{`: the
  value was not shown, and the sentence did not hold together. It is now kept
  as its own slot, `${"$"}` or `${"%"}`, where it would otherwise make an
  escape, in wording and in expressions, and also where a loop or a list fills
  in the sign. The value or condition is now checked like any other, so a wrong
  name in it is reported. A condition in an expression's text is written back as
  a condition; it was written as literal text, so a survey that was written and
  read again meant something else. A literal `%{if` in an expression, written
  `%%{if`, is held as `${"%"}{if`, so that it is not taken for a condition. A
  host that reads the normalized survey shows a slot that holds text as that
  text, and a survey without such a sign or escape is held as before. See
  [how to write a sign before a value](spec/language.md#content-markup).

## 0.3.2

- Two comparisons with a value that is never held are now warnings. Comparing
  `session.device.type` with text other than `"desktop"`, `"tablet"` or
  `"mobile"`, such as `"smartphone"`, never finds a respondent, and the message
  gives the word to use. Comparing a `conjoint`'s `.value` with `0`, where it
  offers a none option, does not find the respondents who chose none, whose
  value is null: read `.none`. `==`, `!=` and `contains` are read, also through a
  var or a `for` that only copies the value. No survey is rejected that was
  accepted before.

## 0.3.1

- Reading a field from text, a number, or true or false is now an error, as
  reading a field a record does not have already was. `day.value.weekday` is
  reported when `day` holds text, and so are `region.value.label` on a `radio`
  and `visited.value.year` on a `date`. `.length` of text is still read, and a
  value that is unknown or may be a record with that field is not reported. In
  a `forEach` over plain values, such as `over = ["a", "b"]`, the item is the
  value itself: write `part.item`, not `part.item.value`. A survey with this
  mistake was accepted before, and a host may have read the value in place of
  the missing field, so correct it before updating: read a member that exists,
  such as `region.selected.label`, or store a record. See
  [fields of a value](spec/language.md#fields-of-a-value).
- A random order written where it is shown (`order`, `rowOrder`,
  `columnOrder`, a group's `randomize`, or a `shuffle` in a question's or
  loop's own list) no longer has to stay the same when a respondent goes back:
  the host may keep it or draw a new one. An order stored in a `var` with
  `shuffle`, or given by a `pick`, is still drawn once and kept, and its
  `value` records it. The specification required every order to be kept
  before. A survey that relies on that should store the order; see
  [random orders](spec/language.md#random-orders). No survey is accepted or
  rejected differently.

## 0.3.0

- Read the wording last shown to a respondent through `.prompt` on built-in
  questions with prompts. Hosts producing complete output records must supply
  this nullable field, including in loop passes.
- Use [aiFollowUp](spec/elements/aiFollowUp.md) to request open-ended
  follow-ups and read the resulting questions and replies in `.turns`.
- An open survey keeps its typed completion, hover and quota rename in VS Code
  and Monaco while other surveys are edited. Before, about eight checks of other
  text could drop them until the survey was edited again. Hosts using
  `createLanguageService` directly get this by passing `document` to
  `diagnostics` and calling `close` when the document closes.

## 0.2.3

- Text written inside a `for`, such as `label = "Store ${s.city}"`, is now
  checked like any other expression. A misspelled name, a column its table does
  not declare, or a wrong function call in a `${…}` slot or an `%{if …}`
  condition there was accepted before and is now reported.

## 0.2.2

- Reading a column that a table does not declare is now an error wherever a
  row is read, as it already was in the arguments of `lookup`, `lookupRow`,
  `lookupRows` and `column`. `[for c in rows(cities) : c.city if c.region_code
== 3]` is reported when `cities` declares `columns` without `region_code`.
  Tables that do not declare their columns are not checked. A survey with this
  mistake was accepted before; correct the column name or declare the column.

## 0.2.1

- The verifier works out the type of each output once. A survey whose computed
  values build on one another could take over 20 seconds to check and now
  takes under a second. Diagnostics are unchanged.

## 0.2.0

### Quota targets and calendar periods

- A quota cell can take a percentage of another cell's planned limit.
  With `limit = { percent = 8, of = recruitment.combined.limit }`, a plan
  of 1,000 gives 80 and a plan of 1,250 gives 100. A fixed `limit = 80`
  stays 80. Each calculation rounds independently to the nearest integer,
  with ties rounded up. The reference supplies only the planned count.
- Set `period` on a quota to `"day"`, `"week"` (ISO weeks), `"month"`,
  `"quarter"` or `"year"` for separate calendar counters. Each interview
  retains its entry periods on resume and at completion. Omitting the
  field keeps the existing whole-study behavior.
- The verifier checks the period, the percentage (0 through 100 with
  up to six decimal places) and the unquoted `quota.cell.limit` reference.
  Missing, ambiguous, self-referencing and cyclic targets are errors.
  A known zero base is valid. The editors support these fields and references.

### Upgrading

- Existing integer limits keep their meaning. Upgrade readers before
  using the new syntax. Expressions can now read `quota.cell.limit` as an
  integer alongside `quota.cell.full`. Respondent answer shapes are unchanged.
- The normalized API now exposes `QuotaCell.limit` as a number or a
  `{ percent, of }` object. The object keeps the reference as text.
  Consumers that require integer limits should use `resolveQuota`.
  Hosts must honor each quota's period or report the limitation before fielding.

### Dependencies

- Updated Zod to 4.6.7 to address excessive memory use during validation
  of oversized collections ([GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)).

- Generated JSON Schema now uses arrays of primitive types in place of
  equivalent `anyOf` lists. The accepted values are unchanged.

## 0.1.2

A compatible fix: no change to what OSL accepts, to diagnostics or to answer
shapes.

### Fixed

- **Long sums are verified promptly.** Working out the type of `a + b + …`
  inferred each operand of every `+` twice wherever whole numbers are tracked
  (the verifier's checks), so the time doubled with each term: a sum of 30
  conditions, such as `(a && !b ? 1 : 0) + …` counting how many hold, took
  about an hour and blocked whatever was compiling it. Each operand is now
  inferred once, and such a sum is verified in time that grows with its
  length.

## 0.1.1

A compatible fix: no change to what OSL accepts, to diagnostics or to answer
shapes.

### Fixed

- **Escaped template text no longer drops the elements after it.** A string
  holding the `$${` or `%%{` escape followed by `//`, `/*`, `#` or a quote,
  such as `"Hi $${a://b}"`, lost every element after the one it was in, and
  a loop or page lost the rest of its body, with no diagnostic. The source
  scanner that finds each element took the escaped text for an expression and
  `//` there for a comment. It now reads the escaped text as wording, as the
  HCL parser does, so such a document compiles completely.

## 0.1.0 — 2026-12-07

The first release of the **Open Survey Language**: a plain-text language for
writing a survey once, verifying it before it is fielded, and running it on any
host that implements the specification. OSL is HCL, the configuration language
behind Terraform, with survey elements, typed answers and verification rules.
This release fixes the language, its [specification](spec/README.md), the
verifier and the editor tooling at one version.

OSL has been hardened by programming real surveys with it, from short
screeners to studies with several research exercises. 0.1.0 is the first
snapshot stable enough to pin, and the first open to contributors: see
[contributing](CONTRIBUTING.md) and [governance](GOVERNANCE.md).

### Highlights

- **One file, 33 elements.** A survey is a `.osl` file of blocks, one per
  element: structure (`page`, `group`, `forEach`), typed inputs (`text`,
  `number`, `date`, `time`, `textList`, `numberList`), choices (`radio`,
  `checkbox`, `rank`), grids, research exercises, content and data, and
  routing. It diffs and reviews like code, and a person or a model can write
  it.
- **Research designs as first-class elements.** MaxDiff (`maxdiff`) and
  choice-based conjoint (`conjoint`) screens run from a design written as
  data. Each respondent is given a design version, and a loop shows its tasks.
  You don't need a plugin or custom code for either. See
  [Advanced research methods](#advanced-research-methods).
- **Balanced assignment built in.** `pick` hands each respondent items or a
  design version by least fill, balanced on any categories you name, or at
  random. Its counts are defined precisely, including what happens to a
  respondent who drops out or is screened out.
- **Quotas that assign, not only count.** `quota` cells take a condition and
  a limit, end respondents with an over-quota outcome, or only count so that
  routing can read whether a cell is full. With `method = "leastFill"`, a
  respondent who matches several cells is credited to the least-filled one.
- **Loops with typed passes.** `forEach` repeats questions per brand, per
  product or per task, with filtering and shuffling written in `over`. Every
  pass is addressable afterwards (`brand[0].liking.value`). The verifier
  rejects an index that can fall outside the list, or that reads a later
  pass's answer.
- **Grids and card sorts.** `radioGrid`, `checkboxGrid`, `numberGrid` (with
  row and column sums) and `textGrid`. Each row can be bounded, and so can how
  many rows each column takes. A card sort is a pick grid with the
  `cardSort` widget, so a host without one still collects the same answer.
- **Qualitative capture.** `textHighlight` lets respondents mark keyed
  phrases of a passage with coloured pens. `recording` collects audio or
  video and exposes a `transcript`.
- **Outcomes and dispositions.** `outcome`, `mark`, `terminate`, `skip` and
  `quota` state how an interview ends and how it is reported. The built-in
  outcomes `complete`, `screenOut` and `overQuota` mean a simple survey
  declares none.
- **A verifier that finds logic errors, not only typos.** It checks
  references, scope, types, function calls, reachability, files, markup and
  translations. It also reports conditions that the routing before them
  makes always true or always false. See
  [Verification before fielding](#verification-before-fielding).
- **Translations built in.** Translation files (`osl-translations/0`) keyed
  by element and field, one per locale, with fallback to the parent locale and
  then the source. The verifier checks every key against the survey.
- **Editor support everywhere the language goes.** One host-neutral language
  service powers the `osl-verify` CLI, a VS Code extension and a Monaco
  integration with a browser parser. Diagnostics, completion and hover are
  the same in all three.
- **Room to extend.** A `custom` element stands for a component a host
  renders, with props and outputs declared in a JSON Schema subset.
  Namespaced `annotations` carry presentation data that never changes what a
  survey means.

### Advanced research methods

#### MaxDiff and conjoint from a design

A design is data: a `table` whose rows carry `version` and `task` columns. Its
`versions` output gives one record per version. A `pick` gives each respondent
one version by least fill, so versions are spread evenly across completes. A
`forEach` over that version's tasks then shows one screen per task. The
design carries the numbers and the survey carries the wording, so a translated
study reuses the same design file.

```hcl
choiceList "features" {
  choices = [
    { value = 1, label = "Quiet" },
    { value = 2, label = "Compact" },
    { value = 3, label = "Bright" },
    { value = 4, label = "Durable" }
  ]
}

table "featureDesign" {
  from    = file("feature-design.csv")
  columns = { version = "number", task = "number", item = "number" }
}

pick "featureSet" {
  from = featureDesign.versions
}

forEach "featureTasks" {
  over = featureSet.value[0].tasks

  maxdiff "priorities" {
    prompt     = "Which of these matters most to you, and which matters least?"
    set        = featureTasks.item
    items      = features.choices
    mostLabel  = "Most important"
    leastLabel = "Least important"
  }
}
```

- **`maxdiff`** outputs `most` and `least` for each task.
- **`conjoint`** shows the profiles of a task against named `attributes` and
  their levels, with an optional none option. It outputs `value`, `selected`
  (a record of attribute to level) and `none`. Attributes and levels can come
  from shared lists, so a large design is not written out twice.
- Both are always answered. A follow-up, such as an anchoring question or a
  "would you actually buy it" dual response, is an ordinary question inside
  the loop.
- `examples/research.osl` (included in the package) is a complete MaxDiff,
  conjoint and text-highlight survey.

#### Balanced assignment with `pick`

```hcl
pick "assigned" {
  from      = concepts.choices
  count     = 2
  balanceOn = [ageBracket.value]
}

forEach "concept" {
  over = assigned.value

  radio "appeal" {
    prompt  = "How appealing is ${concept.item.label}?"
    choices = [{ value = 1, label = "Not at all" }, { value = 2, label = "Somewhat" }, { value = 3, label = "Very" }]
  }
}
```

- **Least fill** (the default) gives the items with the lowest counts, and
  breaks ties at random.
- **`balanceOn`** keeps those counts even within every category you list, such
  as age, gender or a past purchase.
- **`method = "random"`** draws at random instead.
- **The counts are specified.** An item is counted the moment it is given, so
  respondents who drop out still count, and a screen-out releases the item.
  Every host fills the same way.
- `from` takes any list: a choice list, an earlier answer
  (`brands.selected`), or a design's versions.

#### Quotas

- Cells with a condition and a required `limit`. With an outcome, a
  respondent in a full cell ends over quota. Without one, the quota counts
  and routing reads `<quota>.<cell>.full`.
- **`method = "leastFill"`** assigns a respondent who matches several cells
  to the one with the lowest fraction of its limit filled. Ties are drawn at
  random, and the assignment is kept on replay. This is how overlapping
  quotas (a respondent who qualifies for two regions) and "most needed"
  allocation are written:

```hcl
quota "regions" {
  method  = "leastFill"
  outcome = overQuota

  cell "north" {
    when  = region.value == 1 || region.value == 3
    limit = 300
  }
  cell "south" {
    when  = region.value == 2 || region.value == 3
    limit = 300
  }
}
```

#### Text highlighting and recordings

- **`textHighlight`** writes each markable unit as a Markdown link to a key,
  as in `[tough stains](#stains)`. The survey decides the units, never the
  host, so results are comparable across hosts and languages: a translation
  keeps the same keys. Pens can carry a fixed colour, because "highlight in
  green" must be true. `min` and `max` bound how many units are marked.
- **`recording`** takes `audioOnly`, `minSeconds`, `maxSeconds` and opt-outs
  for respondents who cannot record. Its value is `{ id, seconds }`, and it
  outputs a `transcript` that later questions can read.

#### Data, tables and computed values

- **`table`** holds inline rows or a CSV file, with declared `columns`, so
  every `lookup` is type-checked without opening the file.
- **`var`** computes typed values and records, such as segments, scores or
  piped text. `param` reads values passed in at the start of an interview.
- **Expressions** have a fixed, typed function library: `for`
  comprehensions, `containsAny` and `containsAll`, `top`, `except`, `recode`,
  `dateDiff`, `round`, `formatList`, which writes "A, B and C" in the
  respondent's language, and more. Every call is checked.

### Verification before fielding

`osl-verify` (and every editor) reports mistakes that would otherwise surface
in field. Given this screener:

```hcl invalid condition-always-false
metadata {
  name   = "Screener"
  locale = "en-US"
}

radio "S1" {
  prompt  = "Do you own a car?"
  choices = [
    { value = 1, label = "Yes" },
    { value = 2, label = "No", terminate = true }
  ]
}

radio "S2" {
  prompt  = "How often do you drive it?"
  when    = S1.value == 2
  choices = [{ value = 1, label = "Daily" }, { value = 2, label = "Weekly" }]
}

number "S3" {
  prompt = "How many cars do you own?"
  when   = S1.value
}
```

it says:

```text
screener.osl:22:12: low: this field takes true or false; `S1.value` is a number or null. Compare it: `S1.value != null && S1.value != 0`
screener.osl:16:13: condition-always-false: `S2` is never shown: its `when` is false for everyone who reaches it: picking 2 on `S1` ends the survey. Remove it, or fix its `when` or the routing before it.
```

- **Types throughout.** Every element output is typed, comparisons must be
  between one type, and conditions must be exactly true or false. A value that
  could be null, such as an unanswered question, has to be tested. Only
  true or false reads the same in every language a survey is exported to.
- **Routing analysis.** It finds conditions that the routing before them
  decides, from terminates, skips, choices that end the survey and required
  questions. It also checks that every element is reachable.
- **Loops, files, markup and translations.** It checks out-of-range loop
  indexes, missing files and columns, Markdown limited to the HTML OSL allows,
  and translation keys that do not exist.
- **Readable findings.** Each finding has a stable code (see
  [diagnostics](spec/diagnostics.md)), an exact location and, where one
  exists, a hint with the fix. Invalid source is reported, never rewritten.

### Downloads

| Asset                      | What                                                                                                                                    |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `questra-ai-osl-0.1.0.tgz` | The `@questra-ai/osl` package: core, language service, Monaco integration, browser parser, `osl-verify` CLI, specification and examples |
| `osl-0.1.0.vsix`           | The VS Code extension                                                                                                                   |
| `SHA256SUMS`               | Checksums: `sha256sum -c SHA256SUMS`                                                                                                    |

```sh
npm install ./questra-ai-osl-0.1.0.tgz
npx osl-verify survey.osl
code --install-extension osl-0.1.0.vsix
```

Nothing is published to npm or to the VS Code Marketplace yet.

### Stability and what comes next

- **Versioning.** Before 1.0, an incompatible change to the language or the
  API increments the minor version (0.2.0), and a compatible fix increments
  the patch (0.1.1). Every release's notes call out each change to what is
  accepted, to diagnostics and to answer shapes.
- **Nightly builds.** The `nightly` pre-release is `main`, verified every
  night that `main` changes. It is for trying what is coming. Pin a `v*` release for anything
  that must keep working. See [releasing](docs/releasing.md).
- **Contributing.** Every change is a pull request that updates the
  specification, verifier, language service, editors and tests together.
  Start with [contributing](CONTRIBUTING.md) and
  [adding or changing an element](docs/adding-resources.md).

### Language reference

The full definition of 0.1.0, area by area. The [specification](spec/README.md)
is normative.

- **Elements.** A survey is a `.osl` file of HCL blocks, one per element, 33
  kinds in all: `metadata`, `page`, `group` and `forEach` for structure;
  `text`, `number`, `date`, `time`, `textList` and `numberList` for typed
  inputs; `radio`, `checkbox` and `rank` for choices; `radioGrid`,
  `checkboxGrid`, `numberGrid` and `textGrid` for grids; `pick`, `maxdiff`,
  `conjoint`, `textHighlight` and `recording` for research; `display`,
  `choiceList`, `param`, `var`, `table` and `custom` for content and data; and
  `outcome`, `mark`, `terminate`, `skip` and `quota` for routing. A name the language
  does not have is reported as an unknown element, attribute, member or
  function, and so is an attribute written outside any element.
- **Mark an outcome.** A named `mark` records a built-in or declared outcome when reached and continues the interview. Its condition is optional.
- **Structure.** `metadata` holds the survey's `name`, source `locale`,
  optional `progressBar` (`true`, `false`, or `{ position, showPercentage }`),
  optional `allowBack`, and `defaultOutcomes`, and a survey has at most one. A `page` is one screen: its elements are nested blocks inside it, it takes
  `minSeconds`, `allowBack` and `when`, exposes `elapsedSeconds`, and never holds another page. An element written
  outside any page is a page of its own; the survey's order is the order its
  elements are written in. A `group` conditions (`when`) its nested children,
  sets `allowBack` for its screens when outside a page,
  and, with `randomize = true`, shuffles them. Nesting never changes an
  element's name. Every presented element also exposes `elapsedSeconds`. A `forEach` repeats its body once per item of `over`, where
  shuffling and filtering are written. The loop's name is the list of its
  passes, each with `item`, `index` and the body's elements: inside the body
  `brand.item` and `brand.index` are the current pass, anywhere else a pass is
  read by index (`brand[0]`) or with a `for`. An index that can fall outside
  the list, or that reads a later pass's answers from inside the body, is an
  error unless guarded.
- **Typed inputs and validation.** `text`, `number`, `date` and `time` collect
  one value, `textList` and `numberList` several, from `minEntries` to
  `maxEntries`. Limits are plain fields on the elements they apply to (`min`,
  `max`, `minLength`, `maxLength`, `format`, `pattern`, `integer`, a date's
  `precision`), and on a list apply to each entry. `placeholder` and `optOut`
  are fields of the typed inputs. `validation` holds `{ expression, message }`
  rules and `confirmation` holds `{ when, message }` one-time soft prompts on every question; `messages` rewords the built-in failures, with only
  the keys an element's failures need. A `pattern` is limited to the
  regular-expression subset every engine shares, and is fixed text: a `${…}`
  slot or an expression in it is an error. `default`, `disabled` and
  `autoSet` set a question's initial value, its editability, and an answer
  that skips it.
- **Choices.** On `radio`, `checkbox` and `rank`, `choices` is a literal list
  or any expression that produces one (`brands.choices`, `Q1.selected`,
  `concat(Q7.shown, [ … ])`). A list holds choices and groups
  (`{ key, label, order, locked, choices }`), whose values and keys are
  written as they are, never as an expression; a choice may be `locked`,
  conditional (`when`), carry an `otherSpecify` write-in (required when the
  choice is picked, unless `required = false`) or end the survey
  (`terminate = true`, or `terminate = { outcome = x, message = "…" }` with
  both fields optional), and on a `checkbox` be `exclusive`. `order` is
  `shuffle`, `alphabetical`, `rotate` or `flip`, and a group has its own. A
  list read from an element keeps each choice's settings. Each element outputs
  `value`, `selected` (`{ value, label, otherText }`), `choices`, `shown`,
  `answered` and `presented`.
- **Grids.** `radioGrid`, `checkboxGrid`, `numberGrid` and `textGrid` ask one
  question across `rows` and `columns`, each a list like `choices` (groups
  included) or an expression, ordered by `rowOrder` and `columnOrder`. A row
  may carry its own `leftLabel` and `rightLabel`. Answers are read by row value
  (`Q3.value["taste"]`, `Q3.selected["taste"].label`). The pick grids bound how
  many rows pick each column (`columnMin`, `columnMax`), and a `checkboxGrid`
  the picks in each row (`min`, `max`, an `exclusive` column); a pick grid's
  column may carry `terminate`. A `numberGrid` limits each cell like a
  `number` and totals rows or columns with `rowSum` and `columnSum`, each a
  number or an expression, with a `sum` message; a `textGrid` limits each cell
  like a `text`. Both may leave out `columns`, and both take one `optOut` for
  the whole question. A card sort is a pick grid with
  `"osl/widget" = "cardSort"`.
- **Research.** `pick` gives each respondent `count` items (default 1) from
  any list in `from`, always as a list in `value`: by least fill (the
  default; the lowest-count items, ties broken at random, an item counted the
  moment it is given, so the counts include respondents who later drop out,
  while a screen-out releases the item), balanced on the categories in `balanceOn`, or by a random draw
  (`method = "random"`). A design is data in a `table` whose columns include
  `version` and `task`; its `versions` lists one record per version,
  `{ version, tasks }`, and `pick` gives each respondent one
  (`from = claimDesign.versions`). A `forEach` over the version's tasks shows
  one screen each: `maxdiff` (`set`, `items`, `mostLabel`, `leastLabel`;
  outputs `most` and `least`) or `conjoint` (`profiles`, `attributes` with
  their levels, `noneLabel`; outputs `value`, `selected` and `none`, an open
  item). Both are always answered. `textHighlight` writes its units as
  Markdown links in `text` (`[tough stains](#stains)`), with pens of an
  optional hex `color`, and a translation keeps the same unit keys.
  `recording` takes `audioOnly`, `minSeconds`, `maxSeconds` and `optOut`; its
  value is `{ id, seconds }` and it outputs a `transcript`.
- **Content and data.** `display` shows content. A `choiceList` declares a
  list of choices for several questions. A `param` has a `type`, optional
  `choices` and `default`, and outputs `value`, `supplied` and `selected`. A
  `var` is an `expression` with an optional, inferred `type`, may hold a
  record, and may label its values with `choices`. A `table` holds inline
  `rows`, each cell written as it is, or a file, and may declare its
  `columns`, against which every lookup is checked without opening the file. A `custom` element stands for something
  no other element describes: a `component` the host renders, given `props`,
  with `outputs` declared in a subset of JSON Schema and read by name.
- **Routing and outcomes.** An `outcome` states its `disposition`, a reporting
  `label` and the translated closing `message`. An outcome is never required:
  a `terminate` with none ends with the built-in outcome `screenOut`,
  finishing without an earlier outcome ends with the built-in outcome `complete`, and
  a quota can end a respondent with the built-in outcome `overQuota`. The
  built-in outcomes are never declared, and an `outcome` named after one is
  an error; `metadata.defaultOutcomes` words them, each with an optional
  plain-text `label` and a translated `message`
  (`defaultOutcomes = { screenOut = { message = "…" } }`), and takes no other
  key. An exit closes with its own `message`, else its declared outcome's,
  else the `defaultOutcomes` message for its outcome's disposition, else the
  host's wording, and `resolveEnding` gives a host an exit's outcome,
  disposition and message. A `skip` jumps forward to a later question,
  `display` or `page` named by reference (`to = Q9`). A `quota` holds `cell`
  blocks with a `when` and a required `limit`, an optional outcome whose
  disposition is `overQuota`, and outputs `<quota>.<cell>.full` and
  `<quota>.cells`; without an outcome it counts but never ends anyone.
- **Percentage-full quota allocation.** A quota may select one matching cell by the fraction of its limit filled.
- **Expressions.** HCL expressions with a fixed function library, typed
  element outputs, `for` comprehensions and `${…}` piping in content. Names
  are case-sensitive. A field holds one expression: text left over after it,
  two expressions joined by a comma and an assignment are errors. An answer
  is always read through `.value`. `concat` joins lists and keeps the type of
  their items; `formatList(items, "and" | "or")` writes a list a respondent
  reads in their own language, and `join` joins values mechanically.
  `containsAny`, `containsAll`, `today`, `dateDiff`, `round` and `trim` cover
  common conditions; dates are ISO 8601 text. Calls are checked for the
  function's name, its number of arguments and its keyword arguments, and the
  regular-expression functions use the portable pattern subset. Arguments are
  checked against their types: a list parameter of a function (the first
  argument of `contains`, `length`, `except`, `top`, `shuffle`, `recode`,
  `join` and `formatList`, and both arguments of `containsAny` and
  `containsAll`) given a value whose type is known and is not a list, such as
  a number, text, true or false or a choice, is an error that names the
  function, the argument, the list it takes and the type it was given; a list
  as the second argument of `contains` is an error unless the first is a list
  of lists; each argument of `sum`, `min` and `max` is a list or a number,
  and a value of another known type there is the same error; and a `for` over
  a value of a known type that is not a list or a record is the same error.
  `top`, `except` and `shuffle` always give a list. Any argument of
  `concat`, the first included, may be one item. A value of unknown type is
  not checked. The
  finding may carry a hint: text points to `regex("@", email.value) != null`,
  or to `regexall` where `regex(…)` was counted, as in `length(regex(…))`, and
  `contains(Q1.value, [6, 98])` with `Q1.value` one value points to
  `contains([6, 98], Q1.value)`. `regex` returns one match and `regexall`
  every match. `&&`, `||` and `!` take true or false and give true or false,
  and so do the test of a conditional, the `if` of a `for` and a condition
  field such as `when`: a value of a known type that is not exactly true or
  false there (a number, text, a list, a choice, a record, or a value that
  may be null, such as an unanswered true-or-false answer) is an error, whose
  hint writes the explicit test (`== true`, `!= null`, `!= 0`,
  `length(x) > 0`, behind `x != null &&` for a number or list that may be
  null, so an unanswered one still reads as false) or, where `&&` or `||`
  chose a value, the conditional that chooses it
  (`Q2.value != null ? Q2.value : []`). Only true or false reads the same in
  every language a survey is written out in. A value of unknown type is not
  checked. `==` and `!=` give true or false with null on either side, `&&`
  and `||` read their right operand only when the left one does not decide,
  and the `.value` of a `var` with a declared `type` is null as well when its
  expression may be. A conditional in a `${…}` slot is held as an
  `%{if …}` directive, whose test is checked, and is written back as one.
  `shuffle` is
  stable per respondent. `session` holds `device.type`, `device.os`,
  `device.browser`, `locale` and `elapsedSeconds`. A survey names a file with
  `file("name")` and reads it through `.url`, `.text` or `.json`; a bare
  `file("name")` is written only as `table.from`. See the
  [expression reference](spec/expressions.md).
- **Comparisons of one type.** `==`, `!=`, `<`, `<=`, `>` and `>=` between values whose types are known and differ, such as a number and text, are an error, with a hint to read `.none` where a conjoint's `.value` is compared with text. A table that declares its `columns` gives typed rows through `rows`, `lookupRow` and `lookupRows`, so its cells are checked too. Only the verifier's type checks read those rows typed: every other reader, such as a transpiler choosing how to store a value, sees their cells as unknown, as before. The verifier reads a cell as its column's type, not as possibly null, so `if row.available` over a boolean column is not reported. Its type checks read the key of a `for` as the item's index over a list and as text over a record, no longer as the item's type.
- **Whole-number defaults.** The verifier reads `round(n)` without `places` as a whole number, as the function gives, and so a sum, difference or product of whole numbers, such as `seats.value * 12`, so a question with `integer = true` can take a computed `default` such as `round(price.value * seats.value)` or `seats.value * 12`. A number where only a whole number fits is reported with that hint. Every other reader of expression types sees them as numbers, as before.
- **Content** is CommonMark Markdown with `<u>`, `<br>` and a colour-only
  `<span>` as the only HTML. As in every quoted string, `$${` and `%%{` write
  a literal `${` and `%{`, which is not a slot. A string inside an expression
  (a `label` in a `for` list of choices) holds its slots as written, strings
  quoted in them included: `"${lookup(t, "code", x, "label")}"`. Plain text (`metadata.name`,
  a `placeholder`, a `prefix` or `suffix`, an `outcome`'s `label` and a
  `label` in `metadata.defaultOutcomes`) is
  shown as written and is never piped: a `${…}` slot in it is an error.
- **Annotations** are presentation data on every element that a host may
  ignore; an annotation never changes what OSL defines and holds nothing a
  respondent reads. Keys are namespaced; a key without a namespace is a
  warning. The `osl/` namespace is reserved for `osl/widget`, `osl/multiline`
  and `osl/mask`, and any other key in it is an error. Values are plain values
  or objects and are never checked. An element has an input mask (`osl/mask`)
  or a rule about the answer (`format` or `pattern`), never both.
- **Translations** come from translation files in the `osl-translations/0`
  format, one per target locale. The target locales are the locales that have
  any translation, with fallback to parent locales and then to the source.

### Tooling

- **Verification.** A parser, a schema for every element, and a verifier that
  checks references, scope, types, function calls, reachability, files,
  content markup and translations, shared by the `osl-verify` CLI and both
  editors. Invalid source is reported, never rewritten.
- **Conditions the routing decides.** A `when`, a skip's or terminate's
  `when`, or a validation rule that the routing before it makes true for
  everyone who reaches it is a `condition-always-true` warning, and one it
  makes false for everyone is a `condition-always-false` warning, located at
  the condition and naming the routing. Skips passed, terminates, choices that
  end the survey, the enclosing page and group, and required questions asked
  on every path are the evidence; only choice values, pick-grid rows,
  `answered`, `presented` and literals are decided, up to 4,096 combinations
  of answers and within a cap on the work for each condition and for the
  survey, and anything else keeps the verifier silent.
- **Missing values named.** A schema error about a value the compiled
  program does not have, left out or written as one the compiler could not
  read, names the element, the nested block and the attribute, as in
  `cell "old" of quota "ageQuota" has no usable limit: expected number`,
  instead of only "Invalid input: expected number, received undefined".
- **Packages.** `@questra-ai/osl` exposes the core, the host-neutral language
  service, a Monaco integration and a browser parser; a VS Code extension uses
  the same language service. Nothing is published to a registry or
  marketplace.
- **Documentation.** Every OSL snippet in the specification, the README and
  the contributor documentation is verified by a test.
