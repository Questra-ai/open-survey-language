# `receive` — Bind external data

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Declares a typed value supplied from outside respondent input.

## Inputs

`type`, `from`, optional `choices` and `default` describe the external binding, such as a query-string value. Its default contract is separate from respondent draft initialization; it has no input `disabled` field.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

`value` exposes the typed binding; the existing kind also admits `answered` and `presented`. Hosts supply and validate external data against the declared contract.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#receive).
- [Complete normalized input schema](../schemas/receive.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
