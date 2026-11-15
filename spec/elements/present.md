# `present` — Display content

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Presents content without collecting an answer.

## Inputs

`content` contains HTML-bearing text with `${...}` piping. Optional `when` controls participation; page membership and tags describe presentation context.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

`presented` records presentation. There is no answer value. Content checking validates references and tag balance, not HTML sanitization.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#present).
- [Complete normalized input schema](../schemas/present.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
