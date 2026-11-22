# `metadata` — Describe the study

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Names the study and its source locale, in an anonymous block.

## Fields

```hcl
metadata {
  name   = "Commuting habits"
  locale = "en-GB"
}
```

`name` is the study's name, plain text that can be translated. It is not an
element name. `locale` is the source locale: the language the survey's text is
written in, `en-US` when left out. The target locales are those that have any
[translation](../language.md#translations).

Like every element, it accepts [`annotations`](../language.md#annotations),
for survey-wide presentation data.

## Outputs

None. Nothing reads `metadata` in an expression.

## Reference

- [Fields and mapping](../fields.md#metadata) and the
  [normalized schema](../schemas/metadata.json).
- [all-resources.osl](../../examples/all-resources.osl).
