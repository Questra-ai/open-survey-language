# `time` — Collect a time of day

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects a time of day with no date.

## Fields

`precision` is `hour`, `minute` (the default) or `second`. Values are ISO 8601 text with no time zone, written to exactly that precision: `"13"`, `"13:45"` or `"13:45:30"`. `min` and `max` are the earliest and latest allowed answers within one day, each a literal at the element's precision or an expression producing one. A literal that is not a valid time at that precision, or a literal `min` later than a literal `max`, is an error. `messages` accepts `required` and `range`.

```hcl
time "woke" {
  prompt = "What time did you wake up today?"
  min    = "04:00"
}
```

[Initial values, editability and auto-set](../language.md#initial-values-editability-and-auto-set) defines `default`, `disabled` and `autoSet`; `when` shows the question only while it holds. The [typed inputs](../language.md#typed-inputs-and-validation) section defines the fields every typed input shares: `prompt`, `instructions`, `placeholder`, `optional`, `optOut`, `validation`, `confirmation` and `messages`. A field this page does not list is an unknown attribute on this element.

Like every element, it accepts [`annotations`](../language.md#annotations). Its human-readable fields are translated in a [translation file](../language.md#translations), among them `placeholder`, `messages.<failure>` and `optOut.<value>.label`.

## Outputs

`prompt` returns the [last wording shown](../language.md#presented-wording), or null if never shown.

`value` is the submitted time as text at the element's precision, or null. `optOut` is the value of the opt-out the respondent ticked, or null; when it is set, `value` is null. `answered` is true once an answer or an opt-out is submitted. `presented` is false when the element was not shown, including when `autoSet` recorded its value. `elapsedSeconds` is the seconds spent on its screen from render to submission across visits, or null when not presented or not submitted.

## Reference

- [Fields, outputs and mapping](../fields.md#time).
- [Normalized schema](../schemas/time.json) and [output schema](../outputs/time.json).
- [Example](../../examples/all-resources.osl).
