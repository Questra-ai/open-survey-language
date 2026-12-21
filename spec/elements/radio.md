# `radio` — Choose one option

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects one choice from a list.

## Fields

`prompt` and `choices` are required. `choices` is a literal list of choices
and groups or any expression that produces one, and `order` arranges it; both
follow the [choice rules](../language.md#choices-and-groups), which this
element shares with [`checkbox`](checkbox.md) and [`rank`](rank.md). A choice
on a `radio` may be `locked`, conditional (`when`), carry an `otherSpecify`
write-in or end the survey with `terminate`; it takes no `exclusive`.

```hcl
outcome "declined" {
  disposition = "screenOut"
  message     = "Thank you for your time."
}

radio "transport" {
  prompt       = "How do you usually get to work?"
  instructions = "Pick the one you use most days."
  order        = "shuffle"
  choices = [
    { value = "car", label = "By car" },
    { value = "bus", label = "By bus" },
    { value = "bike", label = "By bike" },
    { value = "other", label = "Another way", locked = true, otherSpecify = { prompt = "How?" } },
    { value = "none", label = "I do not travel to work", locked = true, terminate = { outcome = declined } }
  ]
  messages = { required = "Please pick one." }
}
```

`instructions`, `optional`, `validation`, `confirmation` and `messages` are as on every
question; `messages` takes only `required`, the wording shown when no choice
is picked. [Initial values, editability and auto-set](../language.md#initial-values-editability-and-auto-set)
defines `default`, `disabled` and `autoSet`; `when` shows the question only
while it holds. A field this page does not list is an unknown attribute on this
element.

Like every element, it accepts [`annotations`](../language.md#annotations),
such as `"osl/widget" = "dropdown"`. Its human-readable fields are translated
in a [translation file](../language.md#translations).

## Outputs

`prompt` returns the [last wording shown](../language.md#presented-wording), or null if never shown.

| Output           | What it is                                                                                                                          |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `value`          | The picked value, or null.                                                                                                          |
| `selected`       | The picked choice as `{ value, label, otherText }`, or null. `otherText` is the write-in, else null.                                |
| `choices`        | Its choices and groups in the order written, with their settings.                                                                   |
| `shown`          | Its choices in the order this respondent saw them, groups opened in place.                                                          |
| `answered`       | An answer was submitted.                                                                                                            |
| `presented`      | The question was shown.                                                                                                             |
| `elapsedSeconds` | Seconds spent on the screen showing this element from render to submission across visits; null when not presented or not submitted. |

`selected.label` is the label as the respondent read it. `value` and
`selected` are both null or name the same choice. A choice value is never
null, so `value == null` means no choice:

| State                        | `value`    | `selected`        | `answered` | `presented` |
| ---------------------------- | ---------- | ----------------- | ---------- | ----------- |
| Not reached, or `when` false | null       | null              | false      | false       |
| Shown, not answered          | null       | null              | false      | true        |
| Answered                     | the choice | the picked record | true       | true        |
| Answered by `autoSet`        | the choice | the picked record | true       | false       |

`otherText` is set only for a choice with `otherSpecify`. When that choice is
picked, the write-in must be filled in unless the choice is written
`otherSpecify = { required = false }`. Write-in text is kept as the respondent
typed it.

## Reference

- [Fields, outputs and mapping](../fields.md#radio), the
  [normalized schema](../schemas/radio.json) and the
  [output schema](../outputs/radio.json).
- [radio-settings.osl](../../examples/radio-settings.osl): every setting of a
  `radio`, in a page.
