# `var` — Work out a value

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

A value worked out from other answers. It asks nothing and shows nothing.

## Inputs

```hcl
var "isAdult" {
  expression = S1.value >= 18
}

var "customer" {
  expression = lookupRow(customers, "id", customerId.value)
}

var "ageBand" {
  expression = S1.value < 35 ? 1 : S1.value < 55 ? 2 : 3
  choices = [
    { value = 1, label = "18 to 34" },
    { value = 2, label = "35 to 54" },
    { value = 3, label = "55 and over" }
  ]
}
```

`expression` is required. It may produce a single value, a list or a record, such as a whole row from `lookupRow`. `type` is optional: `text`, `number`, `boolean`, `date` or `time`. Left out, the type is inferred from the expression; given, the expression is checked against it. A list or a record is always inferred.

`choices` is an optional literal list of `{ value, label }` entries. It only adds labels: a coded variable is an expression that produces a code, or a list of codes, with `choices` to label them. Each value must be one the var can hold. Labels are translated, each addressed by its value.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its choice labels can be translated in a [translation file](../language.md#translations).

## Outputs and dependencies

- `value`: the result, of the declared or inferred type.
- `selected`: the declared choice for the value, as `{ value, label }`, or for a var that holds a list, the declared choices for its values in list order. Only on a var that declares `choices`; reading it otherwise is an error.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#var).
- [Complete normalized input schema](../schemas/var.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/radio-natural.osl).
