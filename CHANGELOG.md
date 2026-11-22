# Changelog

## 0.1.0 — working draft

The first working draft of the Open Survey Language. Nothing has been released,
so this entry describes the language as it is, not how it got here.

- **Language.** A survey is a `.osl` file of HCL blocks, one per element. The
  element kinds: `metadata`, `page`, `group` and `forEach` for structure;
  `text`, `number`, `date`, `time`, `textList`, `numberList`, `radio`,
  `checkbox`, `rank`, `radioGrid`, `checkboxGrid`, `numberGrid`, `textGrid`, `maxdiff`,
  `conjoint`, `recording` and `textHighlight` for answers; `display`,
  `choiceList`, `table`, `param`, `var` and `custom` for content and
  data; `skip`, `quota`, `terminate` and `outcome` for routing and
  outcomes; `assign` for research designs. See the
  [specification](spec/README.md).
- **Structure.** `metadata` holds the survey's `name` and source `locale`. A
  `page` is one screen: its elements are nested blocks inside it, it takes
  `minSeconds` and `when`, and it never holds another page. An element written
  outside any page is a page of its own; the survey's order is document order.
  A `group` orders (`randomize`) and conditions (`when`) its nested children.
  Nesting in a page or group never changes an element's name. A `forEach`
  repeats its body once per item of `over`, where shuffling and filtering are
  written. The loop's name is the list of its passes, each with `item`, `index`
  and the body's elements: inside the body `brand.item` and `brand.index` are
  the current pass, anywhere else a pass is read by index (`brand[0]`) or with a
  `for`. An index that can fall outside the list, or that reads a later pass's
  answers from inside the body, is an error unless guarded.
- **Routing and data.** An `outcome` states its `disposition`, a reporting
  `label` and the translated closing `message`; a `terminate` may name one as a
  reference (`outcome = underage`). An outcome is never required: a `terminate`
  with none ends with the built-in outcome `screenOut`, and finishing without a
  terminate ends with the built-in outcome `complete`. A `skip` jumps forward to a later question,
  `display` or `page` named by reference (`to = Q9`). A `quota` holds `cell` blocks with a
  `when` and a required `limit`, an optional `overQuota` outcome, and outputs
  `<quota>.<cell>.full` and `<quota>.cells`. A `param` has a `type`, optional
  `choices` and `default`, and outputs `value`, `supplied` and `selected`. A `var`
  has one form, an `expression` with an optional, inferred `type`, and may hold a
  record. A `table` may declare its `columns`, against which every lookup is
  checked without opening the file.
- **Research elements.** A design is data in a `table`; `assign` names it
  (`design = claimDesign`) and gives each respondent one version, by least fill,
  with outputs `version` and `tasks`. A `forEach` over the tasks shows one screen
  each: `maxdiff` (`set`, `items`, `mostLabel`, `leastLabel`; outputs `most` and
  `least`) or `conjoint` (`profiles`, `attributes` with their levels,
  `noneLabel`; outputs `value`, `selected` and `none`, still to be confirmed).
  Both are always answered. `textHighlight` writes its units as Markdown links
  in `text` (`[tough stains](#stains)`), with pens of an optional hex `color`,
  and a translation keeps the same unit keys. `recording` takes `audioOnly`,
  `minSeconds`, `maxSeconds` and `optOut`; its value is `{ id, seconds }` and it
  outputs a `transcript`. Each takes `messages` for the failures it can have.
- **Expressions.** HCL expressions with a fixed function library, typed element
  outputs (`value`, `selected`, `answered`, `presented` and element-specific
  members), `for` comprehensions and `${…}` piping in content. `concat` joins
  lists and keeps the type of their items; `formatList(items, "and" | "or")`
  writes a list a respondent reads in their own language, so no wording sits in
  a slot, and `join` joins values mechanically. `containsAny`, `containsAll`,
  `today`, `dateDiff`, `round` and `trim` cover common conditions; dates are ISO
  8601 text. Calls are checked for their number of arguments and their keyword
  arguments, and the regular-expression functions use the portable pattern
  subset. `shuffle` is stable per respondent. `session` holds
  `session.device.type`, `session.device.os`, `session.device.browser`,
  `session.locale` and `session.elapsedSeconds`. A survey names a file with
  `file("name")` and reads it through `.url`, `.text` or `.json`; a bare
  `file("name")` is written only as `table.from`. See the
  [expression reference](spec/expressions.md).
- **Typed inputs and validation.** `text`, `number`, `date` and `time` collect
  one value, `textList` and `numberList` several, from `minEntries` to
  `maxEntries`. Simple limits are plain fields on the elements they apply to
  (`min`, `max`, `minLength`, `maxLength`, `format`, `pattern`), and on a list
  apply to each entry; `validation` holds `{ expression, message }` rules on
  every element that has it; `messages` rewords the built-in failures, with only
  the keys an element's failures need. A `pattern` is limited to the
  regular-expression subset every engine shares.
- **Choices.** On `radio`, `checkbox` and `rank`, `choices` is a literal list or
  any expression that produces one (`brands.choices`, `Q1.selected`,
  `concat(Q7.shown, [ … ])`). A list holds choices and groups
  (`{ key, label, order, choices }`); a choice may be `locked`, conditional
  (`when`), carry an `otherSpecify` write-in or end the survey under an
  outcome (`terminate = true`, or `terminate = { outcome = x, message = "…" }`
  with both fields optional). `order` is `shuffle`,
  `alphabetical`, `rotate` or `flip`, and a group has its own. Each element
  outputs `value`, `selected` (`{ value, label, otherText }`), `choices`, `shown`,
  `answered` and `presented`, and accepts `messages` (`required`, and `range` on
  `checkbox` and `rank`).
- **Grids.** `radioGrid`, `checkboxGrid`, `numberGrid` and `textGrid` ask one
  question across `rows` and `columns`, each a list like `choices` (groups
  included) or an expression, ordered by `rowOrder` and `columnOrder`. A row may
  carry its own `leftLabel` and `rightLabel`. Answers are read by row value
  (`Q3.value["taste"]`, `Q3.selected["taste"].label`). The pick grids bound how
  many rows pick each column (`columnMin`, `columnMax`) and a `checkboxGrid` the
  picks in each row (`min`, `max`, an `exclusive` column). A pick grid's column
  may carry `terminate`, like a choice: picking it in any row exits. A `numberGrid` limits
  each cell like a `number` and totals rows or columns with `rowSum` and
  `columnSum`, each a number or an expression, with a `sum` message for a total
  that does not match; a `textGrid` limits each cell like a `text`. Both may leave out
  `columns`, and both take one `optOut` for the whole question. A card sort is a
  pick grid with `"osl/widget" = "cardSort"`. `number` and `numberGrid` take a
  `prefix` and `suffix`.
- **Custom.** A `custom` element stands for something no other element
  describes: a `component` the host renders, given `props` (expressions, never
  translated), with an optional translated `prompt` and `instructions`. Its
  `outputs` are declared as JSON Schema limited to `type`, `properties`,
  `required`, `items`, `enum`, `minimum`, `maximum`, `minItems`, `maxItems`,
  `minLength` and `maxLength`, and to the types `string`, `integer`, `number`,
  `boolean`, `array` and `object`; later expressions read each declared output by
  name, typed from its schema, and reading any other is an error. A host accepts
  only the declared outputs, each matching its schema, and every `validation`
  rule must hold.
- **Content** is CommonMark Markdown with a small allowed set of inline HTML.
- **Annotations**: presentation data on every element, including `metadata`,
  that a host may ignore; an annotation never changes what OSL defines and holds
  nothing a respondent reads. Keys are namespaced; a key without a namespace is
  a warning. The `osl/` namespace is reserved for the keys the specification
  defines (`osl/widget`, `osl/multiline`, `osl/mask`), and any other key in it
  is an error. Values are plain values or objects and are never checked.
- **Translations**: one source locale; translation files in the
  `osl-translations/0` format, one per target locale. The target locales are
  the locales that have any translation.
- **Verification.** A parser, a schema for every element, and a verifier that
  checks references, scope, types, reachability and design constraints, shared by
  the `osl-verify` CLI and both editors. A name the language does not have is
  reported as an unknown element, attribute or member.
- **Tooling.** `@questra-ai/osl` exposes the core, the host-neutral language
  service, a Monaco integration and a browser parser; a VS Code extension uses the
  same language service. Nothing is published to a registry or marketplace.
