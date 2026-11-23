# `outcome` — Declare a way the survey can end

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Declares one way a survey can end. Several exits can share it and are counted together; exits that count alike stay distinct for the researcher.

Every survey has two outcomes that are never declared, each named after its disposition: `screenOut`, which a [`terminate`](terminate.md) with no `outcome` ends with, and `complete`, which a respondent who finishes the survey without a terminate ends with. Neither has a label or a message, so the host uses its own wording unless a terminate gives a `message`. An outcome is declared only to count a group of exits separately or to give them their own wording; declaring an outcome named `screenOut` or `complete` is an error.

## Fields

```hcl
outcome "underage" {
  disposition = "screenOut"
  label       = "Under 18"
  message     = "Thank you for your interest. This study is for adults only."
}
```

`disposition` is required: `complete`, `screenOut` or `overQuota`. It is how the ending counts towards sample size, quotas and payment, and it is stated once, here. `label` is an optional name for reporting; it is [plain text](../language.md#plain-text), never piped, and is not offered to translators. `message` is the optional closing text the respondent reads; it is content, so it can pipe values, and it is translated.

Like every element, it accepts [`annotations`](../language.md#annotations). Its `message` is translated in a [translation file](../language.md#translations); its `label` is not.

## Outputs

None. An outcome, declared or built in, is named by [`terminate.outcome`](terminate.md), by a [`quota`](quota.md)'s `outcome` and by a choice that ends the survey; it is not read in expressions and it is not a skip destination.

## Reference

- [Fields, outputs and mapping](../fields.md#outcome).
- [Normalized schema](../schemas/outcome.json).
- [Example](../../examples/screening.osl).
