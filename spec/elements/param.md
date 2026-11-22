# `param` — Receive a value from outside

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

A value known about the respondent before they answer anything, supplied from outside: on the survey's link, for example. How the value is delivered is the host's business, and the element's name is the name it is supplied under.

## Inputs

```hcl
param "region" {
  type    = "text"
  default = "unknown"
  choices = [
    { value = "us", label = "United States" },
    { value = "uk", label = "United Kingdom" }
  ]
}
```

`type` is required: `text`, `number`, `date` or `time`. `integer = true` restricts a `number` to whole numbers and is an error on any other type. `default` is used when no value is supplied; a literal default must be one of the declared `choices`. `choices` is an optional literal list of `{ value, label }` entries: it lets a code carry a label and lets the verifier check comparisons against the declared values. Each value must suit the type. Labels are translated, each addressed by its value.

A constant is not received; it is a [`var`](var.md). Data about a respondent that lives in a file is not declared one param per column: attach the file as a [`table`](table.md) and look it up by an ID that arrives as a param.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its choice labels can be translated in a [translation file](../language.md#translations).

## Outputs and dependencies

- `value`: the supplied value, or the default; null when neither exists.
- `supplied`: false when the default was used or nothing arrived.
- `selected`: the declared choice the value matches, as `{ value, label }`. Only on a param that declares `choices`; reading it otherwise is an error.

Nothing is shown and nobody answers, so a param has no `presented` or `answered`. The host supplies the value and checks it against the declared type.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#param).
- [Complete normalized input schema](../schemas/param.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
