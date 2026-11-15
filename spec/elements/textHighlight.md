# `textHighlight` — Mark a passage

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects annotations by painting text units with named markers.

## Inputs

`tokens` can describe a passage with `kind = "text"` or explicit phrase choices with `kind = "static"`. Each marker requires a color. Optional highlight bounds constrain responses.

[Shared input behavior](../../docs/input-behavior.md) defines `when`, `default`, `disabled`, `autoSet` and presentation tags. Consult this kind’s schema for accepted configuration; input fields are not universal.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

`value` maps token keys to markers. `tokens` and `markers` expose the authored dimensions, not respondent annotations. `answered` and `presented` expose state.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#texthighlight).
- [Complete normalized input schema](../schemas/textHighlight.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
