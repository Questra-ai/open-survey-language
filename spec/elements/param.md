# `param` — Receive a value from outside

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

A value known about the respondent before they answer anything, supplied from
outside: on the survey's link, for example. How the value is delivered is the
host's business, and the element's name is the name it is supplied under.

## Fields

```hcl
param "region" {
  type    = "text"
  default = "us"
  choices = [
    { value = "us", label = "United States" },
    { value = "uk", label = "United Kingdom" }
  ]
}

display "welcome" {
  content = "Welcome, visitor from ${region.selected.label}."
  when    = region.supplied
}
```

`type` is required: `text`, `number`, `date` or `time`. `integer = true`
restricts a `number` to whole numbers and is an error on any other type.
`default` is used when no value is supplied; a literal default must be one of
the declared `choices`. `choices` is an optional literal list of
`{ value, label }` entries: it lets a code carry a label and lets the verifier
check comparisons against the declared values. Each value must suit the type.

A constant is not received; it is a [`var`](var.md). Data about a respondent
that lives in a file is not declared one param per column: attach the file as
a [`table`](table.md) and look it up by an ID that arrives as a param.

Like every element, it accepts [`annotations`](../language.md#annotations).
Its choice labels are translated in a
[translation file](../language.md#translations), each addressed by its value.

## Outputs

| Output     | What it is                                                                                                                 |
| ---------- | -------------------------------------------------------------------------------------------------------------------------- |
| `value`    | The supplied value, or the default; null when neither exists.                                                              |
| `supplied` | False when the default was used or nothing arrived.                                                                        |
| `selected` | The declared choice the value matches, as `{ value, label }`. Only on a param that declares `choices`; elsewhere an error. |

Nothing is shown and nobody answers, so a param has no `presented` or
`answered`. The host supplies the value and checks it against the declared
type.

## Reference

- [Fields, outputs and mapping](../fields.md#param), the
  [normalized schema](../schemas/param.json) and the
  [output schema](../outputs/param.json).
- [all-resources.osl](../../examples/all-resources.osl).
