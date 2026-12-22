# `number` — Collect a number

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects one number.

## Fields

`integer = true` allows only whole numbers. `min` and `max` are the smallest and largest allowed answers, written as number literals; with `integer = true` they must be whole numbers, and `min` must not exceed `max`. `messages` accepts `required` and `range`. `prefix` and `suffix` are wording shown before and after the box, such as `"$"` or `"%"`; they are [plain text](../language.md#plain-text), translatable and never piped.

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

[Initial values, editability and auto-set](../language.md#initial-values-editability-and-auto-set) defines `default`, `disabled` and `autoSet`; `when` shows the question only while it holds. The [typed inputs](../language.md#typed-inputs-and-validation) section defines the fields every typed input shares: `prompt`, `instructions`, `placeholder`, `optional`, `optOut`, `validation`, `confirmation` and `messages`. A field this page does not list is an unknown attribute on this element.

Like every element, it accepts [`annotations`](../language.md#annotations). Its human-readable fields are translated in a [translation file](../language.md#translations), among them `placeholder`, `prefix`, `suffix`, `messages.<failure>` and `optOut.<value>.label`.

## Outputs

`prompt` returns the [last wording shown](../language.md#presented-wording), or null if never shown.

`value` is the submitted number, or null. It is typed `integer` when `integer = true` and `number` otherwise. `optOut` is the value of the opt-out the respondent ticked, or null; when it is set, `value` is null. `answered` is true once an answer or an opt-out is submitted. `presented` is false when the element was not shown, including when `autoSet` recorded its value. `elapsedSeconds` is the seconds spent on its screen from render to submission across visits, or null when not presented or not submitted.

## Reference

- [Fields, outputs and mapping](../fields.md#number).
- [Normalized schema](../schemas/number.json) and [output schema](../outputs/number.json).
- [Example](../../examples/all-resources.osl).
