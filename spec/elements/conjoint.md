# `conjoint` — Choose a product profile

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

One screen of a choice-based conjoint: the respondent sees several product profiles and chooses one, or none when the screen offers that.

## Inputs

```hcl
conjoint "preferred" {
  prompt     = "Which of these phones would you choose?"
  profiles   = phoneTask.item
  attributes = [
    { name = "brand", label = "Brand", levels = [{ value = "acme", label = "Acme" }, { value = "bolt", label = "Bolt" }] },
    { name = "price", label = "Price", levels = [{ value = 399, label = "$399" }, { value = 499, label = "$499" }] }
  ]
  noneLabel = "I would not choose any of these"
}
```

`profiles` is required: an expression for the rows of the current task, usually the current item of a [`forEach`](forEach.md) (`phoneTask.item`) over an [`assign`](assign.md)'s `tasks`. `attributes` is required: the vocabulary the design's columns refer to. Each attribute has a `name` (its column in the design; unique, letters, digits and underscores), a `label` and `levels`, a list of `{ value, label }` with unique values. Like a [`maxdiff`](maxdiff.md)'s `items`, `attributes` and each attribute's `levels` are ordinary lists: written out, or an expression such as a reference to a shared list. `levels = brands.choices` takes an attribute's levels from a [`choiceList`](choiceList.md); `attributes = phoneAttributes` takes every attribute from an expression that yields `{ name, label, levels }` records, each `levels` a list of `{ value, label }`. With attributes written out, `selected` knows their names; with attributes from an expression, `selected` is a record of attribute name to level. `noneLabel` is optional; when it is given the screen offers a none option with that wording, and when it is left out there is none.

The order of the profiles comes from the design, so the element has nothing to order. A conjoint screen is always answered: it takes no `optional`, `default`, `disabled` or `autoSet`. A follow-up such as "Would you actually buy this?" is an ordinary [`radio`](radio.md) after the `conjoint` inside the loop, with its own name, choices and data.

It accepts `prompt`, `instructions`, `validation` (rules written as expressions) and `messages`, whose only key is `required`. A field this page does not list is an unknown attribute on this element.

Showing the profiles as cards or as a table is presentation: the annotation `"osl/widget" = "card"` or `"osl/widget" = "table"` is the documented best practice. A host without that control shows the profiles its own way and collects the same data.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated in a [translation file](../language.md#translations): `prompt`, `instructions`, `noneLabel`, `attributes.<name>.label`, `attributes.<name>.levels.<value>.label` and `messages.required`. An attribute or level written literally inside an `attributes` or `levels` expression is translated by the same key; one that comes from a shared list is translated where the list is written.

## Outputs and dependencies

| Output      | What it is                                                                                                                                                 |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `value`     | The number the design gives the chosen profile; null when the none option was chosen or the screen was not answered.                                       |
| `selected`  | The chosen profile as a record of attribute name to its level, each `{ value, label }`, as in `preferred.selected.brand.label`; null when none was chosen. |
| `none`      | The respondent chose the none option. Only on a conjoint with `noneLabel`; reading it elsewhere is an error.                                               |
| `answered`  | An answer was submitted.                                                                                                                                   |
| `presented` | The screen was shown.                                                                                                                                      |

Outside the loop, read every screen's answer through the loop, for example `[for answer in phoneTasks.preferred : answer if answer.none]`.

**Open item.** The outputs of `conjoint` are provisional and still to be confirmed: what `value` numbers (how a design numbers the profiles of a task), the shape of `selected`, and `none`.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#conjoint).
- [Complete normalized input schema](../schemas/conjoint.json) and [output schema](../outputs/conjoint.json). Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/research.osl).
