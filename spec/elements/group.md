# `group` — Compose related elements

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Orders and conditions a run of elements.

## Inputs

Nested blocks supply the body: questions, [`display`](display.md), [`var`](var.md), [pages](page.md) and other groups. Names stay flat: a child is referenced by its own name from anywhere, never through the group. Optional `randomize` shuffles the order of the children without renaming them. `when`, when false, shows none of the children: a page's `when` skips one screen, a group's can skip a run of screens.

A group never decides screens. Outside a page, each child is a position of its own in the survey's [order](page.md#order), in the group's order: a question or `display` is a page of its own, and a nested page is that page, so "rotate sections A, B and C" is a group of pages. Inside a page, all the children are on that page, so "shuffle Q5 to Q7 on one screen" is a page holding a group. A group inside a page cannot hold a page.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated in a [translation file](../language.md#translations).

## Outputs and dependencies

`presented` is supported. Child bindings retain their own type-specific outputs and composition scope rules.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#group).
- [Complete normalized input schema](../schemas/group.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
