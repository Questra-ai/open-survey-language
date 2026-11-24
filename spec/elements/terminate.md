# `terminate` — End the survey

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Ends the survey with an outcome: one that is declared, or a built-in one
(`screenOut` when it names none).

## Fields

```hcl
number "S1" {
  prompt   = "How old are you?"
  integer  = true
  optional = true
}

outcome "underage" {
  disposition = "screenOut"
  label       = "Under 18"
  message     = "Thank you for your interest. This study is for adults only."
}

terminate "S1_out" {
  when    = S1.value < 18
  outcome = underage
}

terminate "noAge" {
  when    = !S1.answered
  message = "Thank you for your time."
}
```

`outcome` is optional and names an [`outcome`](outcome.md) as a reference,
without quotes: a declared one, or one of the
[built-in outcomes](outcome.md#built-in-outcomes) `screenOut`, `complete` and
`overQuota`. A terminate with no `outcome` ends the respondent with the
built-in outcome `screenOut`: when the survey declares `outcome "screenOut"`,
that declaration, with its label and message. A name that is unknown or not an
outcome is an error. `when` limits who the terminate ends; without it, every
respondent who reaches it ends there.

`message` optionally replaces the outcome's closing message for this exit
only; it is content and is translated. The respondent reads the terminate's
own `message`, else the message of the outcome it ends with, declared or built
in, else the host's own wording. In the example, `S1_out` closes with
`underage`'s message and `noAge` with its own; without its `message`, `noAge`
would close with the declared `screenOut`'s message, or with the host's
wording when the survey does not declare one. A choice or pick-grid column
that ends the survey follows the same order.

A terminate takes effect where it is written. A question written after an
unconditional terminate is unreachable, unless a [`skip`](skip.md) goes to it.

Like every element, it accepts [`annotations`](../language.md#annotations).
Its `message` is translated in a
[translation file](../language.md#translations).

## Outputs

None: nothing can read a terminate after the survey has ended. The host
applies the ending and reports it under the outcome.

## Reference

- [Fields and mapping](../fields.md#terminate) and the
  [normalized schema](../schemas/terminate.json).
- [screening.osl](../../examples/screening.osl).
