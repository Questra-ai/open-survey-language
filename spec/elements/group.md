# `group` — Compose related elements

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Groups child resources into a presentation unit.

## Inputs

Nested resource blocks supply the body. Optional `randomize` changes child display order without renaming children; `when`, page membership and tags have their declared meanings. Page membership is not inherited by children.

A group is one element in the survey's [order](page.md#order). `separator = "merge"`, the default, shows its children together on one page: the group's own page when it names one, otherwise a page of its own where the group is written. `separator = "segment"` gives each child a page of its own, in the group's order, where the group is written; a group that names a page is shown on that one page whatever its separator. Inside a segmented group, children that name the same declared page share one page, at the first of them.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

`presented` is supported. Child bindings retain their own type-specific outputs and composition scope rules.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#group).
- [Complete normalized input schema](../schemas/group.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
