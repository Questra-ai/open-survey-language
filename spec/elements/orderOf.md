# `orderOf` — Rank options

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects an ordered ranking from a choice source.

## Inputs

Declare `choices`, a `prompt` and optional `min`/`max` ranking bounds. A source can carry forward prior selections so respondents rank only relevant options.

[Shared input behavior](../../docs/input-behavior.md) defines `when`, `default`, `disabled`, `autoSet` and presentation tags. Consult this kind’s schema for accepted configuration; input fields are not universal.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

`value` is an array in rank order; `answered` and `presented` are supported. The expression member reference describes selection access and array traversal.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#orderof).
- [Complete normalized input schema](../schemas/orderOf.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
