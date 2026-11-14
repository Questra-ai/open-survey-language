# `oneOf` — Choose one option

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects one typed choice from a literal or dynamic choice source.

## Inputs

`choices` accepts literal choices, direct expressions/comprehensions and supported source wrappers. Values are typed and unique; `1` and `"1"` differ. Configure nonempty `prompt`, boolean validation predicates, choice ordering and shared input behavior. `noAnswer = { code, label }` declares an explicit opt-out.

[Shared input behavior](../../docs/input-behavior.md) defines `when`, `default`, `disabled`, `autoSet` and presentation tags. Consult this kind’s schema for accepted configuration; input fields are not universal.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

`value` is the submitted typed value or null. `selected` is a nullable `{ value, label }` snapshot with a resolved label, without choice configuration. Other outputs are `answered`, `presented`, `otherText`, `noAnswer` and `entryTrace`. An opt-out has no selected value and still counts as answered.

## Contract details

The [complete output schema](../outputs/oneOf.json) describes the snapshot shape. Resource refinements also enforce consistency. See [implemented contract and design history](../../docs/oneof.md); its implementation-status section distinguishes accepted behavior from historical proposals and consumer decisions.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#oneof).
- [Complete normalized input schema](../schemas/oneOf.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/oneof-natural.osl).
