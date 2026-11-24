# `outcome` — Declare a way the survey can end

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Declares one way a survey can end. Several exits can share it and are counted together; exits that count alike stay distinct for the researcher.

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

## Built-in outcomes

Every survey has three outcomes without declaring them, each named after its disposition:

| Outcome     | A respondent ends with it when                                                                           |
| ----------- | -------------------------------------------------------------------------------------------------------- |
| `screenOut` | a [`terminate`](terminate.md), or a choice's `terminate`, names no outcome, or names `screenOut`         |
| `complete`  | they finish the survey without an earlier outcome, or a terminate names `complete`                       |
| `overQuota` | a [`quota`](quota.md) that names `overQuota` finds them in a full cell, or a terminate names `overQuota` |

A built-in outcome is never declared. Its wording, a `label` and a `message`, is given in [`metadata.defaultOutcomes`](metadata.md#default-outcomes). An `outcome` named `screenOut`, `complete` or `overQuota` is an error that points there:

```hcl invalid low
outcome "screenOut" { # error: screenOut is built in; word it in metadata.defaultOutcomes
  disposition = "screenOut"
  message     = "Thank you for your time."
}
```

```hcl
metadata {
  name = "Commuting habits"
  defaultOutcomes = {
    screenOut = { label = "Screened out", message = "Thank you for your time." }
  }
}
```

## Closing message

The closing message of an exit is, in order:

1. the exit's own `message`, on a [`terminate`](terminate.md) or on the inline `terminate` of a choice or a pick-grid column;
2. else the `message` of the outcome the exit ends with, when that outcome is declared;
3. else the `message` that [`metadata.defaultOutcomes`](metadata.md#default-outcomes) gives the outcome's disposition;
4. else the host's own wording.

A declared outcome with no message of its own falls back to the default for its disposition: with the `defaultOutcomes` above, an exit that ends with `underage` closes with `underage`'s message, while one that ends with a declared outcome whose disposition is `screenOut` and that has no message, such as `outcome "declined" { disposition = "screenOut" }`, closes with "Thank you for your time.". A [`quota`](quota.md) has no `message` of its own, so its ending starts at step 2. A respondent who finishes the survey without an earlier outcome ends with `complete`, and reads `defaultOutcomes.complete.message` when there is one.

A [mark](mark.md) can record any of these outcomes while the respondent continues.

## Outputs

None. An outcome, declared or built in, is named by [`terminate.outcome`](terminate.md), by a [`quota`](quota.md)'s `outcome` and by a choice that ends the survey; it is not read in expressions and it is not a skip destination.

## Reference

- [Fields, outputs and mapping](../fields.md#outcome).
- [Normalized schema](../schemas/outcome.json).
- [Resolving an exit's outcome, disposition and closing message](../../packages/osl-core/src/endings.ts).
- [Example](../../examples/screening.osl).
