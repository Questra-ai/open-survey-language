# Writing OSL: lean authoring

[Specification overview](README.md) · [Shared language rules](language.md) · [Survey examples](examples.md)

This page is guidance, not an additional rule: it describes how to write the
shortest definition that says what the survey does, whether a person writes it
by hand or a tool generates it. What it leaves out has a default or follows
from the document's order, so omitting it does not change the meaning. A lean
definition is quicker to review and cheaper to generate.

## Pages

A survey's order is the document's order of page positions (see
[order](elements/page.md#order)). Three rules follow:

1. **No `page` block for an element alone on its page.** A question, `display`
   or `group` that names no page is a page of its own, where it is written.
   Write the element and nothing else.
2. **A `page` block only to put several elements on one page.** Write the
   declaration where that page belongs in the survey: its position is where the
   block is written. Join elements to it with `page = name.id`, and write them
   right after the declaration, which is the convention.
3. **Never `after`.** It is not an attribute, and writing it is an error. To
   move a page, move its block; to move an element, move the element.

```hcl
page "household" {}

number "adults" {
  page    = household.id
  integer = true
  prompt  = "How many adults live in your household?"
}

number "children" {
  page    = household.id
  integer = true
  prompt  = "How many children live in your household?"
}
```

Keep a single-element page block only when something refers to the page
itself.

## Logic

- **Skip with `when`.** Put `when` on each element that is shown only in some
  cases rather than writing a `skip` past it. The condition then sits on the
  element it governs and stays correct when elements are moved. Keep `skip` for
  jumps that a condition on the skipped elements cannot express simply.
- **Declare each outcome once.** Write one `outcome` per way the survey can
  end, with its `disposition`, and name it from every `terminate` that ends
  with it; a duplicate name is reported. Put the closing text in the outcome's
  `message`, so it is written and translated once; give a `terminate` its own
  `message` only when that exit needs different wording.
- **Terminate where it is decided.** A `terminate` takes effect where it is
  written, so place it right after the question whose answer decides it, with
  that condition in `when`.

## Choices and attributes

- **Share repeated choices.** When several questions offer the same choices,
  declare them once in a `choiceList` and write `choices = list.choices` in
  each question. Choices used by one question stay inline.
- **Omit defaults.** Leave out an attribute that equals its default: a question
  is required unless it says `optional = true`, a `checkbox` has `min = 1`.
  Write `optional = true` only on a question
  that may be left unanswered.

## Names and comments

- **Names are identities.** An element's name is its stable identifier in
  expressions and in the collected data; its prompt and labels are display
  text. When the questionnaire numbers its questions, use those labels as the
  names (`S1`, `Q4a`) so data and document match; otherwise use a short
  lower camel case name. Names start with a letter and contain only letters,
  digits and underscores.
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
}

outcome "notWorking" {
  disposition = "screenOut"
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
    { value = false, label = "No" }
  ]
}

terminate "S1End" {
  outcome = notWorking
  when    = S1.value == false
}

page "commute" {}

radio "Q1" {
  page    = commute.id
  prompt  = "How do you usually travel to work?"
  choices = modes.choices
}

checkbox "Q2" {
  page     = commute.id
  prompt   = "Which other ways have you travelled to work this year?"
  choices  = modes.choices
  optional = true
}

number "Q3" {
  integer = true
  prompt  = "How many minutes does your journey to work usually take?"
  when    = Q1.value != "walk"
}

text "Q4" {
  prompt   = "Is there anything else you would like to tell us?"
  optional = true

  annotations = { "osl/multiline" = true }
}
```

The survey has four pages: `S1`, `commute` with `Q1` and `Q2`, `Q3` (skipped
for those who walk) and `Q4`. The `outcome` and `choiceList` are
declarations, not pages, so where they are written does not change the order.
