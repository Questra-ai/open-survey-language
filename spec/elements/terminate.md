# `terminate` — End the survey

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Ends the survey with a declared outcome.

## Inputs

```hcl
terminate "S1_out" {
  when    = S1.value < 18
  outcome = underage
}
```

`outcome` is required and names a declared [`outcome`](outcome.md) as a reference, without quotes. Nothing defaults to a screen-out: a name that is missing, unknown or not an outcome is an error. `when` limits who the terminate ends; without it, every respondent who reaches it ends there. `message` optionally replaces the outcome's closing message for this exit only; it is content and is translated.

A terminate takes effect where it is written. A question written after an unconditional terminate is unreachable, unless a [`skip`](skip.md) goes to it.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its `message` can be translated in a [translation file](../language.md#translations).

## Outputs and dependencies

None: nothing can read a terminate after the survey has ended. The host applies the ending and reports it under the outcome.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#terminate).
- [Complete normalized input schema](../schemas/terminate.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/connected.osl).
