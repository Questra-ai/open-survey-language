# `compute` — Derive a value

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Defines a typed result from other elements and expressions.

## Inputs

`type` and `expression` declare the derived binding. `items` and choice configuration apply where specified by the schema. Expression dependencies participate in scope and type checking.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

`value` exposes the derived result. A compute binding does not collect a respondent answer or expose input presentation state.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#compute).
- [Complete normalized input schema](../schemas/compute.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/oneof-natural.osl).
