# `choiceList` — Share a list of choices

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Declares a list of choices once, for several questions to use.

## Fields

`choices` is required: a literal list of choices and groups, as the
[choice rules](../language.md#choices-and-groups) define, with values unique
across the list. Settings on a choice (`locked`, `when`, `exclusive`,
`otherSpecify`, `terminate`) travel with the list wherever it is used. A list
worked out by an expression is a [`var`](var.md). A `choiceList` asks nothing
and shows nothing.

```hcl
choiceList "brands" {
  choices = [
    { value = 1, label = "Acme" },
    { value = 2, label = "Bolt" },
    { value = 3, label = "Cask" },
    { value = 99, label = "None of these", exclusive = true, locked = true }
  ]
}

checkbox "aware" {
  prompt  = "Which of these brands have you heard of?"
  choices = brands.choices
}

radio "favourite" {
  prompt  = "Which of them is your favourite?"
  choices = [for c in brands.choices : c if contains(aware.value, c.value) && c.value != 99]
}
```

Like every element, it accepts [`annotations`](../language.md#annotations).
Its labels are translated on the `choiceList`, once for every question that
uses it.

## Outputs

| Output    | What it is                                                        |
| --------- | ----------------------------------------------------------------- |
| `choices` | Its choices and groups in the order written, with their settings. |

Reading `choices` gives the list as written: it does not filter, reorder or
evaluate anything, and carries no respondent state. A question that uses it
applies its own `order` and each choice's `when`.

## Reference

- [Fields, outputs and mapping](../fields.md#choicelist), the
  [normalized schema](../schemas/choiceList.json) and the
  [output schema](../outputs/choiceList.json).
- [shared-choices.osl](../../examples/shared-choices.osl).
