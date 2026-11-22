# `text` — Collect text

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects one string.

## Inputs

`minLength` and `maxLength` bound its length in characters. `format` is one of `email`, `phone` or `url`; the host checks that the answer is a well-formed address, telephone number or URL, by its own rules. `pattern` is a regular expression the whole answer must match, written in the [portable pattern subset](../language.md#patterns); a pattern outside it is an error. `format` and `pattern` may be combined, and an answer must satisfy both. `messages` accepts `required`, `length` and `format` (which also covers `pattern`).

A box sized for a paragraph is presentation: the annotation `"osl/multiline" = true`. An input mask that inserts dashes or spaces while typing is the annotation `"osl/mask"`; it never changes the stored value and is separate from `format`, which a host cannot ignore.

```hcl
text "email" {
  prompt      = "What is your email address?"
  placeholder = "name@example.com"
  format      = "email"
  maxLength   = 120
  messages    = { format = "Please enter a valid email address." }
}
```

[Shared input behavior](../../docs/input-behavior.md) defines `when`, `default`, `disabled` and `autoSet`. The [typed inputs](../language.md#typed-inputs-and-validation) section defines the fields every typed input shares: `prompt`, `instructions`, `placeholder`, `optional`, `optOut`, `validation` and `messages`. A field this page does not list is an unknown attribute on this element.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated in a [translation file](../language.md#translations), including `placeholder`, `messages.<failure>` and `optOut.<value>.label`.

## Outputs and dependencies

`value` is the submitted string, or null. `optOut` is the value of the opt-out the respondent ticked, or null; when it is set, `value` is null. `answered` is true once an answer or an opt-out is submitted. `presented` is false when the element was not shown, including when `autoSet` recorded its value.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#text).
- [Complete normalized input schema](../schemas/text.json) and [output schema](../outputs/text.json). Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
