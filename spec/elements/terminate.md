# `terminate` — End the survey

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Ends the survey with an outcome: one that is declared, or the built-in
`screenOut`.

## Fields

```hcl
number "S1" {
  prompt  = "How old are you?"
  integer = true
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
without quotes: a declared one, or one of the built-in outcomes `screenOut` and
`complete`. A terminate with no `outcome` ends the respondent with the
built-in outcome `screenOut`. A name that is unknown or not an outcome is an
error. `when` limits who the terminate ends; without it, every respondent who
reaches it ends there. `message` optionally replaces the outcome's closing
message for this exit only; it is content and is translated. With no message
on the terminate or its outcome, the host uses its own wording.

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
