# `numberList` — Collect several numbers

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects several number answers under one prompt. The answers have no labels of their own; answers with labels are a grid.

## Inputs

`maxEntries` is how many answers can be given and is required. `minEntries` is how many must be given and defaults to 1; only `optional = true` permits no answers. Both are whole numbers of at least 1, and `minEntries` must not exceed `maxEntries`.

`integer`, `min` and `max` apply to each answer, exactly as on [`number`](number.md): `min` and `max` are the smallest and largest allowed number, written as number literals; with `integer = true` they must be whole numbers, and `min` must not exceed `max`.

`messages` accepts `required` and `range`. `range` is a number outside `min` and `max`. Fewer answers than `minEntries`, including none, is the `required` failure. No key covers more answers than `maxEntries`; a host uses its own wording for that.

```hcl
numberList "childAges" {
  prompt     = "How old is each of your children?"
  minEntries = 1
  maxEntries = 6
  integer    = true
  min        = 0
  max        = 25
}
```

[Shared input behavior](../../docs/input-behavior.md) defines `when`, `default`, `disabled` and `autoSet`. The [typed inputs](../language.md#typed-inputs-and-validation) section defines the fields every typed input shares: `prompt`, `instructions`, `placeholder`, `optional`, `optOut`, `validation` and `messages`. A field this page does not list is an unknown attribute on this element.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated in a [translation file](../language.md#translations), including `placeholder`, `messages.<failure>` and `optOut.<value>.label`.

## Outputs and dependencies

`value` is the list of answers given, in order, with blanks left out; it is null before submission and on an opt-out. Its items are typed `integer` when `integer = true`. `optOut` is the value of the opt-out the respondent ticked, or null; when it is set, `value` is null. `answered` is true once an answer or an opt-out is submitted. `presented` is false when the element was not shown, including when `autoSet` recorded its value.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#numberlist).
- [Complete normalized input schema](../schemas/numberList.json) and [output schema](../outputs/numberList.json). Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
