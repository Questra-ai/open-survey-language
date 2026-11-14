# `table` — Look up tabular data

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Declares rectangular data for expression lookups.

## Inputs

Supply inline `rows` or a `from` file source, with `sheet` where applicable. Match columns are chosen by lookup calls.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

Use registered `lookup`, `lookupRow`, `lookupRows`, `column` and `rows` functions. A table does not supply an ordinary respondent `value` member. External file loading remains a host responsibility.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#table).
- [Complete normalized input schema](../schemas/table.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
