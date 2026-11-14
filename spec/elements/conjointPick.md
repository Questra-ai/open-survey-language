# `conjointPick` — Choose a product profile

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects a choice among the profiles in one conjoint task.

## Inputs

`profiles` supplies the current task, commonly from `cross.assigned` through a `forEach` iterator. Configure display, an optional none option, and an optional `dualChoice` follow-up through this kind’s schema.

[Shared input behavior](../../docs/input-behavior.md) defines `when`, `default`, `disabled`, `autoSet` and presentation tags. Consult this kind’s schema for accepted configuration; input fields are not universal.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

`value` is inferred from the element type of `profiles`, with an unanswered/null alternative; `answered` and `presented` expose state. Answers inside a loop are accessed through the loop binding outside its body.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#conjointpick).
- [Complete normalized input schema](../schemas/conjointPick.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/cross.osl).
