# `conjoint` — Choose a product profile

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

One screen of a choice-based conjoint: the respondent sees several product
profiles and chooses one, or none when the screen offers that.

## Fields

```hcl
table "phoneDesign" {
  from    = file("phone-design.csv")
  columns = { version = "number", task = "number", concept = "number", brand = "text", price = "number" }
}

pick "phoneSet" {
  from = phoneDesign.versions
}

forEach "phoneTask" {
  over = phoneSet.value[0].tasks

  conjoint "preferred" {
    prompt     = "Which of these phones would you choose?"
    profiles   = phoneTask.item
    attributes = [
      { name = "brand", label = "Brand", levels = [{ value = "acme", label = "Acme" }, { value = "bolt", label = "Bolt" }] },
      { name = "price", label = "Price", levels = [{ value = 399, label = "$399" }, { value = 499, label = "$499" }] }
    ]
    noneLabel   = "I would not choose any of these"
    annotations = { "osl/widget" = "table" }
  }
}

var "noneCount" {
  expression = length([for pass in phoneTask : pass if pass.preferred.none])
}
```

`profiles` is required: an expression for the rows of the current task,
usually the current item of a [`forEach`](forEach.md) (`phoneTask.item`) over
the `tasks` of the version a [`pick`](pick.md) gave
(`over = phoneSet.value[0].tasks`); the design's layout is on the
[`table`](table.md#research-designs) page. `attributes` is required: the vocabulary
the design's columns refer to. Each attribute has a `name` (its column in the
design; unique, letters, digits and underscores), a `label` and `levels`, a
list of `{ value, label }` with unique values. Like a
[`maxdiff`](maxdiff.md)'s `items`, `attributes` and each attribute's `levels`
are ordinary lists: written out, or an expression such as a reference to a
shared list. `levels = brands.choices` takes an attribute's levels from a
[`choiceList`](choiceList.md); `attributes = phoneAttributes.value` takes every
attribute from a `var` that yields `{ name, label, levels }` records. With
attributes written out, `selected` knows their names; with attributes from an
expression, `selected` is a record of attribute name to level. `noneLabel` is
optional; when it is given the screen offers a none option with that wording,
and when it is left out there is none.

The order of the profiles comes from the design, so the element has nothing to
order. A conjoint screen is always answered: it takes no `optional`,
`default`, `disabled` or `autoSet`. A follow-up such as "Would you actually
buy this?" is an ordinary [`radio`](radio.md) after the `conjoint` inside the
loop.

It also accepts `instructions`, `validation`, `confirmation`, `messages`, whose only key is
`required`, and `when`. A field this page does not list is an unknown
attribute on this element. Showing the profiles as cards or as a table is
presentation: `"osl/widget" = "card"` or `"osl/widget" = "table"`.

Like every element, it accepts [`annotations`](../language.md#annotations).
Its human-readable fields are translated in a
[translation file](../language.md#translations): `prompt`, `instructions`,
`noneLabel`, `attributes.<name>.label`,
`attributes.<name>.levels.<value>.label` and `messages.required`. An attribute
or level written literally inside an expression is translated by the same key;
one that comes from a shared list is translated where the list is written.

## Outputs

`prompt` returns the [last wording shown](../language.md#presented-wording), or null if never shown.

| Output           | What it is                                                                                                                                                 |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `value`          | The number the design gives the chosen profile; null when the none option was chosen or the screen was not answered.                                       |
| `selected`       | The chosen profile as a record of attribute name to its level, each `{ value, label }`, as in `preferred.selected.brand.label`; null when none was chosen. |
| `none`           | The respondent chose the none option. Only on a conjoint with `noneLabel`; reading it elsewhere is an error.                                               |
| `answered`       | An answer was submitted.                                                                                                                                   |
| `presented`      | The screen was shown.                                                                                                                                      |
| `elapsedSeconds` | Seconds spent on the screen showing this element from render to submission across visits; null when not presented or not submitted.                        |

Outside the loop, read every screen's answer through the loop's passes, as
`noneCount` does above. These outputs are one of the specification's
[open items](../README.md#open-items): what `value` numbers (how a design
numbers the profiles of a task), the shape of `selected`, and `none`.

## Reference

- [Fields, outputs and mapping](../fields.md#conjoint), the
  [normalized schema](../schemas/conjoint.json) and the
  [output schema](../outputs/conjoint.json).
- [research.osl](../../examples/research.osl).
