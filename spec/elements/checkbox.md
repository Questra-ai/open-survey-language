# `checkbox` — Choose several options

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects a set of choices, recording the order they were picked in.

## Fields

`prompt` and `choices` are required. `choices`, `order` and the per-choice
settings follow the [choice rules](../language.md#choices-and-groups). A
`checkbox` choice may also be `exclusive = true`: it excludes every other
pick. This is how "Don't know" and "None of these" are written; there is no
opt-out field.

```hcl
checkbox "sports" {
  prompt = "Which of these sports have you played this year?"
  max    = 3
  choices = [
    { value = "tennis", label = "Tennis" },
    { value = "swimming", label = "Swimming" },
    { value = "running", label = "Running" },
    { value = "other", label = "Something else", otherSpecify = true },
    { value = "none", label = "None of these", exclusive = true, locked = true }
  ]
  messages = { range = "Please pick up to three." }
}
```

`min` and `max` bound the number of picks in a nonempty answer. `min` is a
positive integer and defaults to 1; `max` is a positive integer and defaults to
unlimited; `min` must not exceed `max`. `min = 0` and `max = 0` are errors.
`optional = true` is the only way to allow an empty answer, and it allows only
that: with `min = 2`, an optional question accepts no picks or at least two,
never exactly one. An exclusive choice must be the only pick, and does not
lift `min`: a `min` above one leaves an exclusive choice unusable. A single
consent tick is a `checkbox` with one choice.

A `default` is a list of choice values. `default = []` is an error on a
required question; on an optional one it starts the question empty. A
nonempty default must respect `min`, `max`, the choices and exclusivity.

`messages` accepts `required` (nothing picked) and `range` (a nonempty answer
with fewer picks than `min` or more than `max`). `instructions`, `optional`, `validation` and `confirmation` are as on every question; a `validation` or `confirmation` rule reads the
proposed list of picks as `sports.value`.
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
| `value`          | The picked values in the order picked; null when nothing is picked.                                                                 |
| `selected`       | The picked choices as `{ value, label, otherText }` records, in the order picked; `[]` when unanswered.                             |
| `choices`        | Its choices and groups in the order written, with their settings.                                                                   |
| `shown`          | Its choices in the order this respondent saw them, groups opened in place.                                                          |
| `answered`       | At least one choice was picked.                                                                                                     |
| `presented`      | The question was shown.                                                                                                             |
| `elapsedSeconds` | Seconds spent on the screen showing this element from render to submission across visits; null when not presented or not submitted. |

| State                           | `value`       | `selected`          | `answered` |
| ------------------------------- | ------------- | ------------------- | ---------- |
| Not answered, or skipped        | null          | `[]`                | false      |
| Submitted empty (optional only) | null          | `[]`                | false      |
| Submitted picks                 | nonempty list | one record per pick | true       |

An optional question submitted with nothing picked is unanswered, so
`sports.value == null` shows a follow-up to everyone who left it blank.

When something is picked, `value` and `selected` have the same length and
order, with no value twice.
When a respondent changes their mind, each remaining pick is ordered by when it
was last made. The picks in the order shown are
`[for c in sports.shown : c if contains(sports.value, c.value)]`. A write-in is
read per pick: `sports.selected[0].otherText`, or
`[for c in sports.selected : c.otherText]`; `sports.selected.label` is an
error, because `selected` is a list. `otherText` is set only for a picked
choice with `otherSpecify`, and must be filled in for that pick unless the
choice is written `otherSpecify = { required = false }`.

## Reference

- [Fields, outputs and mapping](../fields.md#checkbox), the
  [normalized schema](../schemas/checkbox.json) and the
  [output schema](../outputs/checkbox.json).
- [checkbox-settings.osl](../../examples/checkbox-settings.osl).
