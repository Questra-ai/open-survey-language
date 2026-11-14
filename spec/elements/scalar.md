# `scalar` — Collect a primitive value

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects text, paragraph, number, integer, boolean or date input.

## Inputs

`scalar` selects the value type. `prompt`, optional instructions, validation and type-specific input settings describe the question. Text/paragraph and number/integer support `repeat` bounds for repeated values.

[Shared input behavior](../../docs/input-behavior.md) defines `when`, `default`, `disabled`, `autoSet` and presentation tags. Consult this kind’s schema for accepted configuration; input fields are not universal.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

`value` follows the declared scalar type, or its repeated array shape. `answered` and `presented` expose the supported state capabilities. Scalar `entryTrace` is retired; the remaining scalar answer contract is still under review.

## Contract details

See [scalar review and trace retirement](../../docs/scalar.md) for implemented removals and explicitly pending answer-contract decisions.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#scalar).
- [Complete normalized input schema](../schemas/scalar.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
