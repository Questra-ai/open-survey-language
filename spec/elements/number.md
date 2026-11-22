# `number` — Collect a number

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects one number.

## Inputs

`integer = true` allows only whole numbers. `min` and `max` are the smallest and largest allowed answers, written as number literals; with `integer = true` they must be whole numbers, and `min` must not exceed `max`. `messages` accepts `required` and `range`. `prefix` and `suffix` are wording shown before and after the box, such as `"$"` or `"%"`; they are plain, translatable text.

```hcl
number "age" {
  prompt  = "How old are you?"
  integer = true
  min     = 18
  max     = 99
  optOut  = [{ value = "refused", label = "Prefer not to say" }]

  messages = {
    required = "Please tell us your age to continue."
    range    = "Please enter an age between 18 and 99."
  }
}
```

[Shared input behavior](../../docs/input-behavior.md) defines `when`, `default`, `disabled` and `autoSet`. The [typed inputs](../language.md#typed-inputs-and-validation) section defines the fields every typed input shares: `prompt`, `instructions`, `placeholder`, `optional`, `optOut`, `validation` and `messages`. A field this page does not list is an unknown attribute on this element.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated in a [translation file](../language.md#translations), including `placeholder`, `prefix`, `suffix`, `messages.<failure>` and `optOut.<value>.label`.

## Outputs and dependencies

`value` is the submitted number, or null. It is typed `integer` when `integer = true` and `number` otherwise. `optOut` is the value of the opt-out the respondent ticked, or null; when it is set, `value` is null. `answered` is true once an answer or an opt-out is submitted. `presented` is false when the element was not shown, including when `autoSet` recorded its value.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#number).
- [Complete normalized input schema](../schemas/number.json) and [output schema](../outputs/number.json). Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
