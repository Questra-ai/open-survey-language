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

`disposition` is `complete`, `screenOut` or `overQuota`, and is required except on a [built-in outcome](#built-in-outcomes), whose name states it. It is how the ending counts towards sample size, quotas and payment, and it is stated once, here. `label` is an optional name for reporting; it is [plain text](../language.md#plain-text), never piped, and is not offered to translators. `message` is the optional closing text the respondent reads; it is content, so it can pipe values, and it is translated.

Like every element, it accepts [`annotations`](../language.md#annotations). Its `message` is translated in a [translation file](../language.md#translations); its `label` is not.

## Built-in outcomes

Every survey has three outcomes without declaring them, each named after its disposition:

| Outcome     | A respondent ends with it when                                                                           |
| ----------- | -------------------------------------------------------------------------------------------------------- |
| `screenOut` | a [`terminate`](terminate.md), or a choice's `terminate`, names no outcome, or names `screenOut`         |
| `complete`  | they finish the survey without a terminate, or a terminate names `complete`                              |
| `overQuota` | a [`quota`](quota.md) that names `overQuota` finds them in a full cell, or a terminate names `overQuota` |

Undeclared, a built-in outcome has no label and no message. A survey declares one to give it a `label` and a `message`; that wording is then the survey's default for its disposition. `disposition` may be left out, because the name states it; written, it must match the name, and a built-in outcome declared with another disposition is an error. The normalized form always carries the disposition. Like any element, a built-in outcome is declared at most once.

```hcl
outcome "screenOut" {
  label   = "Screened out"
  message = "Thank you for your time. This survey is not a match for you today."
}
```

Here every exit that ends with `screenOut` closes with this message unless it gives its own: a terminate that names no outcome, a terminate that names `screenOut`, and a choice or pick-grid column that ends the survey without naming an outcome. A declared outcome with another name and the same disposition, such as `underage` above, keeps its own wording: it does not take the declared `screenOut`'s message, and with no message of its own the host's wording is used.

## Closing message

The closing message of an exit is, in order:

1. the exit's own `message`, on a [`terminate`](terminate.md) or on the inline `terminate` of a choice or a pick-grid column;
2. else the `message` of the outcome the exit ends with, declared or built in;
3. else the host's own wording.

A [`quota`](quota.md) has no `message` of its own, so its ending takes its outcome's message, else the host's wording. A respondent who finishes the survey ends with `complete`, and reads the declared `complete`'s message when there is one.

## Outputs

None. An outcome, declared or built in, is named by [`terminate.outcome`](terminate.md), by a [`quota`](quota.md)'s `outcome` and by a choice that ends the survey; it is not read in expressions and it is not a skip destination.

## Reference

- [Fields, outputs and mapping](../fields.md#outcome).
- [Normalized schema](../schemas/outcome.json).
- [Resolving an exit's outcome, disposition and closing message](../../packages/osl-core/src/endings.ts).
- [Example](../../examples/screening.osl).
