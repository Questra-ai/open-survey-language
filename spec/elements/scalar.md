# `scalar` — Collect a primitive value

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects text, paragraph, number, integer or date input.

## Inputs

`scalar` selects the value type. `prompt`, optional instructions and validation describe the question.

[Shared input behavior](../../docs/input-behavior.md) defines `when`, `default`, `disabled` and `autoSet`. Consult this kind’s schema for accepted configuration; input fields are not universal.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated in a [translation file](../language.md#translations).

## Outputs and dependencies

`value` follows the declared scalar type. `answered` and `presented` expose the supported state capabilities.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#scalar).
- [Complete normalized input schema](../schemas/scalar.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
