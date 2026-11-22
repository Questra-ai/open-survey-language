# `outcome` — Name a survey outcome

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Declares a reusable termination code with reporting meaning.

## Inputs

The block name is the code used by `terminate.code`. `disposition` classifies the outcome and optional `label` names it for reporting; the label is not shown to respondents and is not offered to translators.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated in a [translation file](../language.md#translations).

## Outputs and dependencies

No declared respondent answer output. Termination directives refer to the declared code; it is not a question or skip destination.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#outcome).
- [Complete normalized input schema](../schemas/outcome.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/connected.osl).
