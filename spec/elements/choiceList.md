# `choiceList` — Reuse choice configuration

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Defines a reusable dictionary of choices.

## Inputs

`choices` is a literal list of choices and groups, in the shape the [shared choice rules](radio.md#choices) define, with typed values unique across the list and content labels. Settings on a choice (`exclusive`, `otherSpecify`, `terminate`, `locked`, `when`) travel with the list wherever it is used. A list built from an expression is a `var`. This element has no respondent prompt or input state.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated in a [translation file](../language.md#translations).

## Outputs and dependencies

`choices` is the complete expression-visible member set: a question uses the list as `choices = brands.choices`. It returns detached, unevaluated configuration, groups included, with no respondent state. Reading it does not filter, randomize or evaluate templates. `value`, `selected`, `answered` and `presented` are unavailable.

## Contract details

See the [output schema](../outputs/choiceList.json) and [implementation status and rationale](../../docs/choicelist.md). Consumer template evaluation remains separate from reading configuration.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#choicelist).
- [Complete normalized input schema](../schemas/choiceList.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/choicelist-output.osl).
