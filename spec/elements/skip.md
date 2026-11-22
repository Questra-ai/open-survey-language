# `skip` — Route to a later question

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Declares a conditional jump to a downstream input or presentation screen.

## Inputs

`target` names an allowed destination and `when` supplies the condition. A page declaration, termination directive, design or other logic resource is not a valid target. Forward target resolution is distinct from forward value access.

A `skip` takes effect where it is written in the survey's [order](page.md#order). When its target is on a declared page, it goes to that page, which sits where its `page` block is written.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

`presented` is the supported state member. Reachability checks report statically detectable invalid paths; the host performs navigation.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#skip).
- [Complete normalized input schema](../schemas/skip.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
