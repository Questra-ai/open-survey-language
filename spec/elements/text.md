# `text` — Collect text

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects one string.

## Fields

`minLength` and `maxLength` bound its length in characters. `format` is one of `email`, `phone` or `url`; the host checks that the answer is a well-formed address, telephone number or URL, by its own rules. `pattern` is a regular expression the whole answer must match, written in the [portable pattern subset](../language.md#patterns); a pattern outside it is an error. `format` and `pattern` may be combined, and an answer must satisfy both. `messages` accepts `required`, `length` and `format` (which also covers `pattern`).

A box sized for a paragraph is presentation: the annotation `"osl/multiline" = true`. An input mask that inserts dashes or spaces while typing is the annotation `"osl/mask"`: it helps a respondent type, never checks the answer and never changes the stored value. A rule about the answer is `format` or `pattern`, which a host cannot ignore; a host that shows a `format` may also help the respondent type it. An element has a mask or a rule, never both, because a mask can let a respondent type what the rule refuses: a mask together with `format` or `pattern` is a `low` finding.

```hcl
text "email" {
  prompt      = "What is your email address?"
  placeholder = "name@example.com"
  format      = "email"
  maxLength   = 120
  messages    = { format = "Please enter a valid email address." }
}
```

[Initial values, editability and auto-set](../language.md#initial-values-editability-and-auto-set) defines `default`, `disabled` and `autoSet`; `when` shows the question only while it holds. The [typed inputs](../language.md#typed-inputs-and-validation) section defines the fields every typed input shares: `prompt`, `instructions`, `placeholder`, `optional`, `optOut`, `validation`, `confirmation` and `messages`. A field this page does not list is an unknown attribute on this element.

Like every element, it accepts [`annotations`](../language.md#annotations). Its human-readable fields are translated in a [translation file](../language.md#translations), among them `placeholder`, `messages.<failure>` and `optOut.<value>.label`.

## Outputs

`prompt` returns the [last wording shown](../language.md#presented-wording), or null if never shown.

`value` is the submitted string, or null. `optOut` is the value of the opt-out the respondent ticked, or null; when it is set, `value` is null. `answered` is true once an answer or an opt-out is submitted. `presented` is false when the element was not shown, including when `autoSet` recorded its value. `elapsedSeconds` is the seconds spent on its screen from render to submission across visits, or null when not presented or not submitted.

## Reference

- [Fields, outputs and mapping](../fields.md#text).
- [Normalized schema](../schemas/text.json) and [output schema](../outputs/text.json).
- [Example](../../examples/all-resources.osl).
