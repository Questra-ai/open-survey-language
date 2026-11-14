# `choiceList` — Reuse choice configuration

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Defines a reusable dictionary of choices.

## Inputs

`choices` is a literal array of choice records with typed unique values and content labels. Optional choice configuration remains attached to those records. This element has no respondent prompt or input state.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

`choices` is the complete expression-visible member set. It returns detached, unevaluated configuration with no respondent state. Reading it does not filter, randomize or evaluate templates. `value`, `selected`, `answered` and `presented` are unavailable.

## Contract details

See the [output schema](../outputs/choiceList.json) and [implementation status and rationale](../../docs/choicelist.md). Consumer template evaluation remains separate from reading configuration.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#choicelist).
- [Complete normalized input schema](../schemas/choiceList.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/choicelist-output.osl).
