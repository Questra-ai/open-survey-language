# `matrix` — Ask across two dimensions

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects answers against row and column choice sources.

## Inputs

Declare `rows`, `cols` and an `answer` mode: `pickOne`, `pickMany`, `rate` or `allocate`. The chosen mode determines the answer shape and constraints. `rows` and `cols` are each a literal list of choices and groups or an expression, like a question's [`choices`](radio.md#choices).

[Shared input behavior](../../docs/input-behavior.md) defines `when`, `default`, `disabled` and `autoSet`. Consult this kind’s schema for accepted configuration; input fields are not universal.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated in a [translation file](../language.md#translations).

## Outputs and dependencies

`rows` and `cols` expose static dimensions, not answers. Read responses through `value[row.value]`: a column value/null for pickOne, an array for pickMany, or a column-keyed scalar record for rate/allocate. `answerCount`, `answered` and `presented` provide the documented additional access.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#matrix).
- [Complete normalized input schema](../schemas/matrix.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/matrix.osl).
