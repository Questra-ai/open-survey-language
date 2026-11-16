# `forEach` — Repeat elements over data

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Instantiates a resource body for each item in a source expression.

## Inputs

`over` supplies the collection and `as` names a lexical iterator. Nested resource blocks supply the body. Assignment arrays from sample/cross naturally produce one iteration per task.

A loop sits in the survey's [order](page.md#order) where it is written. Each iteration shows its body in order, each child a page of its own; children that name the same declared page share one page, at the first of them. Iterations cannot share one page, so a loop is never on a page: its `page`, if it has one, does not move it.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

The loop supports `presented`. Outside its body, nested bindings are accessed through the loop name as per-iteration arrays. Bare body names do not escape; nested loops require explicit array traversal.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#foreach).
- [Complete normalized input schema](../schemas/forEach.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/research.osl).
