# `terminate` — End a survey path

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Ends participation with a reason code and optional respondent-facing message.

## Inputs

`when` controls participation and `code` names a termination reason. Omitted code maps to `screenOut`. If any terminationReason declarations exist, the code must match one; otherwise the current verifier remains permissive.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

`presented` is supported. `code` remains an identifier string, not a native resource-reference node. Host execution applies the termination.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#terminate).
- [Complete normalized input schema](../schemas/terminate.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/connected.osl).
