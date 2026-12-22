# `textList` — Collect several text answers

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects several text answers under one prompt. The answers have no labels of their own; answers with labels are a grid.

## Fields

`maxEntries` is how many answers can be given and is required. `minEntries` is how many must be given and defaults to 1; only `optional = true` permits no answers. Both are whole numbers of at least 1, and `minEntries` must not exceed `maxEntries`. `minLength`, `maxLength`, `format` and `pattern` apply to each answer, as on [`text`](text.md); `min` and `max` are not fields of this element. As on `text`, the list has an input mask (`"osl/mask"`) or a rule for its answers (`format` or `pattern`), never both; a mask with either is a `low` finding. `validation` rules address the whole list through the element's name.

`messages` accepts `required`, `length` and `format`. Fewer answers than `minEntries`, including none, is the `required` failure. No key covers more answers than `maxEntries`; a host uses its own wording for that.

```hcl
textList "needs" {
  prompt     = "What needs or plans do you think this product may help you with?"
  minEntries = 1
  maxEntries = 3
  maxLength  = 200
}
```

[Initial values, editability and auto-set](../language.md#initial-values-editability-and-auto-set) defines `default`, `disabled` and `autoSet`; `when` shows the question only while it holds. The [typed inputs](../language.md#typed-inputs-and-validation) section defines the fields every typed input shares: `prompt`, `instructions`, `placeholder`, `optional`, `optOut`, `validation`, `confirmation` and `messages`. A field this page does not list is an unknown attribute on this element.

Like every element, it accepts [`annotations`](../language.md#annotations). Its human-readable fields are translated in a [translation file](../language.md#translations), among them `placeholder`, `messages.<failure>` and `optOut.<value>.label`.

## Outputs

`prompt` returns the [last wording shown](../language.md#presented-wording), or null if never shown.

`value` is the list of answers given, in order, with blanks left out; it is null before submission and on an opt-out. `optOut` is the value of the opt-out the respondent ticked, or null; when it is set, `value` is null. `answered` is true once an answer or an opt-out is submitted. `presented` is false when the element was not shown, including when `autoSet` recorded its value. `elapsedSeconds` is the seconds spent on its screen from render to submission across visits, or null when not presented or not submitted.

## Reference

- [Fields, outputs and mapping](../fields.md#textlist).
- [Normalized schema](../schemas/textList.json) and [output schema](../outputs/textList.json).
- [Example](../../examples/all-resources.osl).
