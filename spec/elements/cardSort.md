# `cardSort` — Assign cards to categories

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects categorization judgments for a set of cards.

## Inputs

Declare `cards`, `categories` and `answer` with `assignOne` or `assignMany`. Per-category constraints and presentation options are defined in the input schema.

[Shared input behavior](../../docs/input-behavior.md) defines `when`, `default`, `disabled`, `autoSet` and presentation tags. Consult this kind’s schema for accepted configuration; input fields are not universal.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

`cards` and `categories` expose the static choices. Read assignments through `value[card.value]`, with shape determined by the answer mode. `answered` and `presented` expose state.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#cardsort).
- [Complete normalized input schema](../schemas/cardSort.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
