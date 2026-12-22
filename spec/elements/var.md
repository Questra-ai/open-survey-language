# `var` — Work out a value

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

A value worked out from answers and other values. It asks nothing and shows
nothing.

## Fields

```hcl
number "S1" {
  prompt  = "How old are you?"
  integer = true
  min     = 18
  max     = 99
}

param "customerId" {
  type = "text"
}

table "customers" {
  from    = file("customers.csv")
  columns = { id = "text", segment = "text", visits = "number" }
}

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

`expression` is required. It may produce a single value, a list or a record,
such as a whole row from `lookupRow`. `type` is optional: `text`, `number`,
`boolean`, `date` or `time`. Left out, the type is inferred from the
expression; given, the expression is checked against it. A list or a record is
always inferred. Store a record when later expressions need several facts about
one thing, because text and numbers have no
[fields](../language.md#fields-of-a-value) to read.

`choices` is an optional literal list of `{ value, label }` entries. It only
adds labels: a coded variable is an expression that produces a code, or a list
of codes, with `choices` to label them. Each value must be one the var can
hold.

A `shuffle` in the expression is drawn once per respondent and kept when they
go back, so a `var` is how a survey fixes and records a
[random order](../language.md#random-orders).

Like every element, it accepts [`annotations`](../language.md#annotations).
Its choice labels are translated in a
[translation file](../language.md#translations), each addressed by its value.

## Outputs

| Output     | What it is                                                                                                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `value`    | The result, of the declared or inferred type.                                                                                                                                                           |
| `selected` | The declared choice for the value, as `{ value, label }`, or for a var that holds a list, the declared choices for its values in list order. Only on a var that declares `choices`; elsewhere an error. |

## Reference

- [Fields, outputs and mapping](../fields.md#var), the
  [normalized schema](../schemas/var.json) and the
  [output schema](../outputs/var.json).
- [all-resources.osl](../../examples/all-resources.osl).
