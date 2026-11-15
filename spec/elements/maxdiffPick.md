# `maxdiffPick` — Choose most and least

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects a best/worst judgment for one set of items.

## Inputs

`items` supplies the current set, commonly the iterator from a `forEach` over `sample.assigned`. `leftLabel` and `rightLabel` describe the two judgments; optional anchor settings belong to this input.

[Shared input behavior](../../docs/input-behavior.md) defines `when`, `default`, `disabled`, `autoSet` and presentation tags. Consult this kind’s schema for accepted configuration; input fields are not universal.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

`most` and `least` each expose one item with the upstream item shape. `value`, `answered` and `presented` are also supported. Outside a loop, traverse per-iteration answers explicitly, for example `[for answer in featureTasks.priorities : answer.most]`.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#maxdiffpick).
- [Complete normalized input schema](../schemas/maxdiffPick.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/research.osl).
