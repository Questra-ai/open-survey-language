# `checkbox` — Choose several options

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects a set of choices while retaining submitted selection order.

## Inputs

`choices` accepts literal and dynamic sources. `min` is a positive integer, defaulting to 1; `max` is a positive bound when present. Only `optional = true` permits an empty ordinary answer. Nonempty answers still obey min/max, and exclusive choices must stand alone. Configure boolean validation predicates and choice ordering separately.

[Shared input behavior](../../docs/input-behavior.md) defines `when`, `default`, `disabled`, `autoSet` and presentation tags. Consult this kind’s schema for accepted configuration; input fields are not universal.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

`value` is a typed array or null. `selected` is an array of `{ value, label, otherText, entryTrace }` answer records in the same order. `answered`, `presented` and `noAnswer` complete the output. Unanswered and opt-out states have null value and empty selected arrays; an optional submitted empty answer has `value = []`. Top-level otherText/entryTrace are not members.

## Contract details

See the [complete answer contract](../../docs/checkbox.md) and [output schema](../outputs/checkbox.json) for null/empty/opt-out states, auxiliary fields, count rules and configuration-aware validation.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#checkbox).
- [Complete normalized input schema](../schemas/checkbox.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/checkbox-answer.osl).
