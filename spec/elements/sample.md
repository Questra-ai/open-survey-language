# `sample` — Assign sets from a pool

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Declares per-respondent selection of items from a flat pool.

## Inputs

`items` supplies the pool. `pickN >= 1`, `rounds >= 1` and `strategy` declare the assignment design.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

`assigned` has shape `T[rounds][pickN]`. A forEach over this output receives one set per iteration, ready for a maxdiffPick or another input.

## Contract details

`sample` declares flat-pool selection. `pickN >= 1` and `rounds >= 1` determine output
shape `[rounds][pickN]`. Strategies are balanced, sparse, rotational, leastFill, random
and weighted. Least-fill can declare balancing expressions and a quota sheet;
weighted designs carry item weights. `.assigned` exposes the selection rounds.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#sample).
- [Complete normalized input schema](../schemas/sample.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/research.osl).
