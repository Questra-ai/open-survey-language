# `rank` — Rank options

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects a ranking of choices, most preferred first.

## Fields

`prompt` and `choices` are required. `choices`, `order` and the per-choice
settings follow the [choice rules](../language.md#choices-and-groups), except
that a ranked choice takes neither `exclusive` nor `terminate`; `locked`,
`when` and `otherSpecify` are allowed. Ties are not part of the language.

`min` (a whole number, at least 0) and `max` (a whole number, at least 1)
bound how many choices are ranked; `min` must not exceed `max`. "Rank your top
three" is `min = 3, max = 3`. A list carried forward from an earlier question
limits the ranking to relevant options:

```hcl
checkbox "tried" {
  prompt = "Which of these snacks have you tried?"
  choices = [
    { value = "chips", label = "Chips" },
    { value = "nuts", label = "Nuts" },
    { value = "fruit", label = "Dried fruit" },
    { value = "bars", label = "Cereal bars" }
  ]
}

rank "favourites" {
  prompt  = "Rank the snacks you have tried, favourite first."
  choices = [for c in tried.shown : c if contains(tried.value, c.value)]
  min     = 1
  max     = 3
}
```

`messages` accepts `required` (nothing ranked) and `range` (fewer ranked
choices than `min` or more than `max`). `instructions`, `optional`, `validation` and `confirmation` are as on every question.
[Initial values, editability and auto-set](../language.md#initial-values-editability-and-auto-set)
defines `default`, `disabled` and `autoSet`; `when` shows the question only
while it holds. A field this page does not list is an unknown attribute on this
element.

Like every element, it accepts [`annotations`](../language.md#annotations).
Its human-readable fields are translated in a
[translation file](../language.md#translations).

## Outputs

`prompt` returns the [last wording shown](../language.md#presented-wording), or null if never shown.

| Output           | What it is                                                                                                                          |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `value`          | The ranked values in rank order, or null.                                                                                           |
| `selected`       | The ranked choices as `{ value, label, otherText }` records, in rank order; `[]` when unanswered.                                   |
| `choices`        | Its choices and groups in the order written, with their settings.                                                                   |
| `shown`          | Its choices in the order this respondent saw them, groups opened in place.                                                          |
| `answered`       | A ranking was submitted.                                                                                                            |
| `presented`      | The question was shown.                                                                                                             |
| `elapsedSeconds` | Seconds spent on the screen showing this element from render to submission across visits; null when not presented or not submitted. |

Two orders exist on this element: the order the choices are shown in
(`order`, `shown`) and the order the respondent ranks them in (`value`,
`selected`). `favourites.value[0]` is the top choice.

## Reference

- [Fields, outputs and mapping](../fields.md#rank), the
  [normalized schema](../schemas/rank.json) and the
  [output schema](../outputs/rank.json).
- [all-resources.osl](../../examples/all-resources.osl).
