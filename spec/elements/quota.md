# `quota` — Declare recruitment cells

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Defines named quota buckets and their eligibility predicates.

## Inputs

Nested `bucket` blocks contain `when` predicates and optional absolute or percentage target/min/max constraints. Bare buckets are tally counters. Percentage constraints require metadata.totalRespondents.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

No declared respondent answer output. The language checks the quota definition; tally persistence and enforcement require a host quota service.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#quota).
- [Complete normalized input schema](../schemas/quota.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
