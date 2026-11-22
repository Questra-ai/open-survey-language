# `date` — Collect a date

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects a calendar date, or a date with a time of day.

## Inputs

`precision` is the finest unit collected: `year`, `month`, `day` (the default), `hour`, `minute` or `second`. A date with a time is a finer precision, not another element. Values are ISO 8601 text with no time zone, written to exactly that precision:

| precision | value                   |
| --------- | ----------------------- |
| `year`    | `"2024"`                |
| `month`   | `"2024-05"`             |
| `day`     | `"2024-05-31"`          |
| `hour`    | `"2024-05-31T13"`       |
| `minute`  | `"2024-05-31T13:45"`    |
| `second`  | `"2024-05-31T13:45:30"` |

`min` and `max` are the earliest and latest allowed answers. Each is a literal at the element's precision or an expression producing one, such as another date's `value`. A literal that is not a valid date at that precision, or a literal `min` later than a literal `max`, is an error. `messages` accepts `required` and `range`.

```hcl
date "visited" {
  prompt    = "When did you last visit?"
  precision = "month"
  min       = "2020-01"
  max       = "2024-12"
}
```

[Shared input behavior](../../docs/input-behavior.md) defines `when`, `default`, `disabled` and `autoSet`. The [typed inputs](../language.md#typed-inputs-and-validation) section defines the fields every typed input shares: `prompt`, `instructions`, `placeholder`, `optional`, `optOut`, `validation` and `messages`. A field this page does not list is an unknown attribute on this element.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated in a [translation file](../language.md#translations), including `placeholder`, `messages.<failure>` and `optOut.<value>.label`.

## Outputs and dependencies

`value` is the submitted date as text at the element's precision, or null. `optOut` is the value of the opt-out the respondent ticked, or null; when it is set, `value` is null. `answered` is true once an answer or an opt-out is submitted. `presented` is false when the element was not shown, including when `autoSet` recorded its value.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#date).
- [Complete normalized input schema](../schemas/date.json) and [output schema](../outputs/date.json). Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
