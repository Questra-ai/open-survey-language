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

`name` is the study's name, [plain text](../language.md#plain-text) that can
be translated and is never piped. It is not an element name. `locale` is the source locale: the language the survey's text is
written in, `en-US` when left out. The target locales are those that have any
[translation](../language.md#translations).

Like every element, it accepts [`annotations`](../language.md#annotations),
for survey-wide presentation data.

A survey has at most one `metadata` block, written at the top level. A second
one is an error, reported on that block; the first stays the survey's
metadata. A survey with none has no name, and its source locale is `en-US`.

```hcl invalid low
metadata {
  name = "Commuting habits"
}

metadata {
  name   = "Commuting habits, second wave" # error: a survey has one metadata block
  locale = "en-GB"
}
```

## Outputs

None. Nothing reads `metadata` in an expression.

## Reference

- [Fields and mapping](../fields.md#metadata) and the
  [normalized schema](../schemas/metadata.json).
- [all-resources.osl](../../examples/all-resources.osl).
