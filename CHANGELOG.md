# Changelog

## 0.1.0 — working draft

The first working draft of the Open Survey Language: the language as this
repository defines it, with its specification, verifier and editor tooling.
See the [specification](spec/README.md).

### Language

- **Comparisons of one type.** `==`, `!=`, `<`, `<=`, `>` and `>=` between values whose types are known and differ, such as a number and text, are an error, with a hint to read `.none` where a conjoint's `.value` is compared with text. A table that declares its `columns` gives typed rows through `rows`, `lookupRow` and `lookupRows`, so its cells are checked too. Only the verifier's type checks read those rows typed: every other reader, such as a transpiler choosing how to store a value, sees their cells as unknown, as before. The verifier reads a cell as its column's type, not as possibly null, so `if row.available` over a boolean column is not reported. Its type checks read the key of a `for` as the item's index over a list and as text over a record, no longer as the item's type.
- **Whole-number defaults.** The verifier reads `round(n)` without `places` as a whole number, as the function gives, and so a sum, difference or product of whole numbers, such as `seats.value * 12`, so a question with `integer = true` can take a computed `default` such as `round(price.value * seats.value)` or `seats.value * 12`. A number where only a whole number fits is reported with that hint. Every other reader of expression types sees them as numbers, as before.
- **Percentage-full quota allocation.** A quota may select one matching cell by the fraction of its limit filled.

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
