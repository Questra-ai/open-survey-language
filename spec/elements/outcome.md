# `outcome` — Declare a way the survey can end

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Declares one way a survey can end. Several exits can share it and are counted together; exits that count alike stay distinct for the researcher.

Every survey has two outcomes that are never declared, each named after its disposition: `screenOut`, which a [`terminate`](terminate.md) with no `outcome` ends with, and `complete`, which a respondent who finishes the survey without a terminate ends with. Neither has a label or a message, so the host uses its own wording unless a terminate gives a `message`. An outcome is declared only to count a group of exits separately or to give them their own wording; declaring an outcome named `screenOut` or `complete` is an error.

## Inputs

```hcl
outcome "underage" {
  disposition = "screenOut"
  label       = "Under 18"
  message     = "Thank you for your interest. This study is for adults only."
}
```

`disposition` is required: `complete`, `screenOut` or `overQuota`. It is how the ending counts towards sample size, quotas and payment, and it is stated once, here. `label` is an optional name for reporting; it is plain text and is not offered to translators. `message` is the optional closing text the respondent reads; it is content, so it can pipe values, and it is translated.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its `message` can be translated in a [translation file](../language.md#translations); its `label` cannot.

## Outputs and dependencies

None. An outcome, declared or built in, is named by [`terminate.outcome`](terminate.md), by a [`quota`](quota.md)'s `outcome` and by a choice that ends the survey; it is not read in expressions and it is not a skip destination.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#outcome).
- [Complete normalized input schema](../schemas/outcome.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/connected.osl).
