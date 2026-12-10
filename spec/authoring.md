# Writing OSL: lean authoring

[Specification overview](README.md) · [Shared language rules](language.md) · [Survey examples](examples.md)

This page is guidance, not an additional rule: it describes how to write the
shortest definition that says what the survey does, whether a person writes it
by hand or a tool generates it. What it leaves out has a default or follows
from the document's order, so omitting it does not change the meaning. A lean
definition is quicker to review and cheaper to generate. Each
[element page](README.md#supported-element-types) lists that element's fields
and outputs.

## Pages

A survey's order is the order its elements are written in (see
[survey order](language.md#pages-groups-and-survey-order)). Three rules
follow:

1. **No `page` block for an element alone on its page.** A question or
   `display` written outside any page is a page of its own, where it is
   written. Write the element and nothing else.
2. **A `page` block only to put several elements on one screen.** Write the
   block where that screen belongs in the survey, and nest its elements inside
   it in the order they are shown. A page holds only questions, `display`,
   `var` and `group`. Routing (`skip`, `terminate`, `quota`, `mark`), a
   `forEach`, a `param` or `pick` and declarations go outside it, and a loop
   nests a page in its body rather than sitting in one.
3. **Move a block to move it.** To move a page, move its block; to move an
   element, move the element. No attribute orders a page or joins an element
   to one: `after` and `page = …` are errors.

```hcl
page "household" {
  number "adults" {
    prompt  = "How many adults live in your household?"
    integer = true
  }

  number "children" {
    prompt  = "How many children live in your household?"
    integer = true
  }
}
```

Nesting in a page or group never changes a name: a later element reads
`adults.value`, never `household.adults`. Keep a page block around a single
element only for what only a page has, such as `minSeconds`.

## Logic

- **Skip with `when`.** Put `when` on each element that is shown only in some
  cases rather than writing a `skip` past it. The condition then sits on the
  element it governs and stays correct when elements are moved. Consecutive
  elements that share one condition go in a `group` with that `when`, written
  once. A group holds only questions, `display`, `var`, pages and groups: a
  `skip`, `terminate`, `quota` or `mark` in that run is written outside the
  group, after it or between two groups that split the run, with the group's
  condition in its own `when` as well. A `forEach` takes no `when`; put its
  condition in `over`, as `over = aware.value == true ? brands.choices : []`,
  since a loop over an empty list is skipped. Keep `skip` for jumps that a
  condition on the skipped elements cannot express simply.
- **Leave out a condition the routing decides.** Everyone who reaches an
  element has come through the routing before it. After a required question
  that everyone is asked ends the survey for "No", a `when` that asks for
  "Yes" hides no one, and the verifier reports it as `condition-always-true`.
  Write no `when` there. If that question is optional, or is asked only in
  some cases, keep the `when`: it still hides whoever left the question blank
  or was never asked it.
- **End where it is decided.** When picking one choice ends the survey, write
  `terminate` on that choice. When the ending depends on something else, such
  as a number, write a `terminate` right after the question whose answer
  decides it, or right after the page or group that question is in, with that
  condition in `when`: a `terminate` takes effect where it is written, and
  neither a page nor a group can hold one.
- **Use the built-in outcomes.** `screenOut`, `complete` and `overQuota` exist
  without being declared: an exit that names no outcome ends with
  `screenOut`, and finishing the survey is `complete`. Word them once in
  `metadata.defaultOutcomes`. Declare an `outcome` only for an ending that is
  reported on its own, with its `disposition`, and name it from every exit
  that ends with it. Put its closing text in its `message`, so it is written
  and translated once; give an exit its own `message` only when that exit
  needs different wording. A `quota` ends a respondent who matches a full
  cell only when it names an outcome whose disposition is `overQuota`, such
  as `outcome = overQuota`; without one it only counts. Its limits are
  counts, never percentages.

```hcl
outcome "ineligible" {
  disposition = "screenOut"
  label       = "Not eligible"
  message     = "Thank you for your time. This study is for working adults."
}

radio "S1" {
  prompt = "Are you currently in paid work?"
  choices = [
    { value = true, label = "Yes" },
    { value = false, label = "No", terminate = { outcome = ineligible } }
  ]
}

number "S2" {
  prompt  = "How old are you?"
  integer = true
}

terminate "S2End" {
  outcome = ineligible
  when    = S2.value < 18
}
```

## Choices and attributes

- **Share repeated choices.** When several questions offer the same choices,
  declare them once in a `choiceList` and write `choices = list.choices` in
  each question. Choices used by one question stay inline.
- **Carry choices forward with an expression.** A question that offers
  earlier picks takes them from the earlier question instead of repeating
  them: `[for c in Q1.shown : c if contains(Q1.value, c.value)]` is what was
  picked at `Q1`, in the order it was shown. `concat(list.choices, [ … ])`
  adds choices to a list. A list that several elements read is worked out
  once, in a `var`.
- **One grid for a battery, one loop for a repeat.** Items rated on one scale
  are one `radioGrid` with `rows` and `columns`, not a question per item.
  Questions asked once per brand are one `forEach` over the brands, not a copy
  per brand; nest a `page` in its body to show them on one screen. After the
  loop its body's names are out of scope, so `Q7.value` there is an error:
  read every pass with `[for pass in brand : pass.Q7.value]`, or one pass by
  index with a guard. Work the guarded read out in a `var`, not in a `${…}`
  among other wording:
  `var "firstWhy" { expression = length(brand) > 0 ? brand[0].Q7.value : "" }`,
  then pipe `${firstWhy.value}`. The `""`, not `null`, leaves the slot empty
  for a respondent whose loop did not run, as for any
  [piped answer that may be missing](language.md#true-or-false). An element
  shown only when the loop ran needs no `var`: its own
  `when = length(brand) > 0` guards `${brand[0].Q7.value}` in its wording.
- **"Don't know" is a choice.** A choice question has no opt-out field: write
  "Don't know" or "None of these" as a choice, with `exclusive = true` on a
  `checkbox` and `locked = true` to keep it in place when the list is
  shuffled. A typed input (`text`, `number`, `date`, …) takes `optOut`
  instead.
- **Keep a `pattern` portable.** A `pattern` stays inside the
  [subset](language.md#patterns) every regular expression engine reads the
  same way; anything outside it is an error. Write `[0-9]` rather than `\d`,
  and a bracket class rather than `\w` or `\s`. A backslash is doubled inside
  an HCL string: `pattern = "[0-9]+\\.[0-9]{2}"`.
- **Omit defaults.** Leave out an attribute that equals its default: a
  question is required unless it says `optional = true`; a `checkbox` takes at
  least one pick (`min = 1`); choices are shown in the order written unless
  the question has an `order`; a `date` is collected to the day;
  `otherSpecify = true` is a write-in that must be filled in;
  `terminate = true` ends with `screenOut`; `metadata.locale` is `en-US`.
  Write `optional = true` only on a question that may be left unanswered.

```hcl
choiceList "brands" {
  choices = [
    { value = "acme", label = "Acme" },
    { value = "bolt", label = "Bolt" },
    { value = "cask", label = "Cask" }
  ]
}

checkbox "Q5" {
  prompt  = "Which of these brands have you bought this year?"
  order   = "shuffle"
  choices = concat(brands.choices, [{ value = "none", label = "None of these", exclusive = true, locked = true }])
}

var "bought" {
  expression = [for c in brands.choices : c if contains(Q5.value, c.value)]
}

radioGrid "Q6" {
  prompt = "How satisfied are you with each brand you bought?"
  rows   = bought.value
  columns = [
    { value = 1, label = "Not satisfied" },
    { value = 2, label = "Satisfied" },
    { value = 3, label = "Very satisfied" }
  ]
  when = length(bought.value) > 0
}

forEach "brand" {
  over = bought.value

  text "Q7" {
    prompt = "What would make you buy ${brand.item.label} more often?"
  }
}
```

## Expressions

- **Read an answer through its outputs.** `Q1.value` is the answer and
  `Q1.selected.label` the label the respondent read; the bare name `Q1` is the
  element, never its answer. A `custom` element has no `value`: read the
  outputs it declares (`Q5.count`), and `Q5.answered` for whether it was
  answered. A list is not broadcast:
  `[for c in Q2.selected : c.label]` reads every label of a `checkbox`.
- **Write conditions that are exactly true or false.** A `when` takes true or
  false, never a value that may be null, a number or a list. Compare
  explicitly: `agree.value == true` for a question whose choices are `true`
  and `false`, `length(Q2.selected) > 0` for picks, `email.answered` for
  whether a question was answered.
- **Compare values of one type.** A comparison takes two numbers, two texts
  or two booleans; a number never equals text, so comparing them is an error.
  Write choice values with the type the conditions use: choices coded
  `value = 1` are tested with `Q1.value == 1`, never `Q1.value == "1"`.
- **Pipe values into wording with `${…}`.** Content, such as a prompt,
  instructions, a choice, row or column label, a message or a `display`'s
  `content`, reads `"How would you rate ${brand.item.label}?"`. A list the
  respondent reads is `${formatList([for c in Q2.selected : c.label], "and")}`,
  which the host words in the respondent's language. A slot holds values,
  such as an answer, a label or a `formatList`, and never wording of its own:
  a translation keeps every slot of its source unchanged, so the words in
  `${Q1.value == 1 ? "do" : "do not"}` can never be translated. Write wording
  that varies as separate elements, each with its own `when`, or as the
  `choices` labels of a `var` that holds a code for each case, piped through
  its `.selected.label`. Content is
  [Markdown](language.md#content-markup): write `**bold**` and `*italic*`;
  the only HTML it allows is `<u>…</u>`, `<br>` and a `<span style="…">` that
  sets `color` or `background-color`. `metadata.name`, a
  `placeholder`, the `prefix` and `suffix` of `number` and `numberGrid`, an
  `outcome`'s `label` and a `label` in `metadata.defaultOutcomes` are
  [plain text](language.md#plain-text): they are shown as written and never
  piped, and a `${…}` in them is an error.

## Names, translations and comments

- **Names are identities.** An element's name is its stable identifier in
  expressions and in the collected data; its prompt and labels are display
  text. When the questionnaire numbers its questions, use those labels as the
  names (`S1`, `Q4a`) so data and document match; otherwise use a short
  lower camel case name. Names start with an ASCII letter, contain only ASCII
  letters, digits and underscores, are at most 64 characters, and are unique
  across the file, inside pages, groups and loops too. They are
  case-sensitive: `q1.value` does not read `Q1`. Choice values are identities
  in the same way: use the questionnaire's codes when it gives them.
- **Translations are files keyed by name.** The survey is written in
  `metadata.locale`; each other locale's text is in a
  [translation file](language.md#translation-files) for that locale
  (`survey.de.translations.json`), keyed by element name and then by field
  key (`prompt`, `choices.weekly.label`). Choices from a `choiceList` are
  translated once, on the `choiceList`. Renaming an element or changing a
  choice value changes its keys, so change the translation files with it.
- **Comment only what the code cannot say.** A comment that restates a block
  (`# Question 3: age`) adds nothing; one that records a reason the definition
  cannot show can help. The serializer does not preserve comments.

## Example

A screener that ends for one answer, two questions that share a page and a
list of choices, a question shown only in some cases and an optional closing
question:

```hcl
metadata {
  name   = "Commuting"
  locale = "en-GB"
  defaultOutcomes = {
    screenOut = { message = "Thank you for your time. This survey is for people in paid work." }
  }
}

choiceList "modes" {
  choices = [
    { value = "car", label = "Car" },
    { value = "bus", label = "Bus or train" },
    { value = "bike", label = "Bicycle" },
    { value = "walk", label = "On foot" }
  ]
}

radio "S1" {
  prompt = "Are you currently in paid work?"
  choices = [
    { value = true, label = "Yes" },
    { value = false, label = "No", terminate = true }
  ]
}

page "commute" {
  radio "Q1" {
    prompt  = "How do you usually travel to work?"
    choices = modes.choices
  }

  checkbox "Q2" {
    prompt   = "Which other ways have you travelled to work this year?"
    choices  = modes.choices
    optional = true
  }
}

number "Q3" {
  prompt  = "How many minutes does your journey to work usually take?"
  integer = true
  when    = Q1.value != "walk"
}

text "Q4" {
  prompt      = "Is there anything else you would like to tell us?"
  optional    = true
  annotations = { "osl/multiline" = true }
}
```

The survey has four pages: `S1`, `commute` with `Q1` and `Q2`, `Q3` (skipped
for those who walk) and `Q4`. Answering "No" at `S1` ends the survey with the
built-in `screenOut`, which closes with the message `metadata` gives it, so
the survey declares no `outcome` and no `terminate`. `metadata` and the
`choiceList` are declarations, not pages, so where they are written does not
change the order. `Q4`'s `osl/multiline` annotation asks for a
paragraph-sized box. The `osl/` namespace holds only `osl/widget`,
`osl/multiline` and `osl/mask`, and any other key in it is an error: an
annotation of your own goes in a namespace of your own, such as
`acme/rowPerPage`.
