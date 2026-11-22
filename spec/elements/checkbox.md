# `checkbox` — Choose several options

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects a set of choices, recording the order they were picked in.

## Inputs

`choices`, `order` and the per-choice settings follow the [shared choice rules](radio.md#choices). A `checkbox` choice may also be `exclusive = true`: it excludes the others and is recorded in `value`. This is how "Don't know" and "None of these" are written; there is no opt-out field.

`min` is a positive integer, defaulting to 1; `max` is a positive bound when present. Only `optional = true` permits an empty answer. Nonempty answers still obey min/max, and exclusive choices must stand alone. A single consent tick is a `checkbox` with one choice and `min = 1`. Configure boolean validation predicates separately.

`messages` accepts `required` (nothing picked) and `range` (a nonempty answer with fewer picks than `min` or more than `max`). Any other key is an error. See [`messages`](../language.md#typed-inputs-and-validation).

[Shared input behavior](../../docs/input-behavior.md) defines `when`, `default`, `disabled` and `autoSet`. Consult this kind’s schema for accepted configuration; input fields are not universal.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated in a [translation file](../language.md#translations), including `messages.<failure>`.

## Outputs and dependencies

| Output      | What it is                                                                                              |
| ----------- | ------------------------------------------------------------------------------------------------------- |
| `value`     | The picked values in the order picked, or null. An optional submitted empty answer is `[]`.             |
| `selected`  | The picked choices as `{ value, label, otherText }` records, in the order picked; `[]` when unanswered. |
| `choices`   | Its choices and groups in the order written, with their settings.                                       |
| `shown`     | Its choices in the order this respondent saw them, groups opened in place.                              |
| `answered`  | An answer (including an empty one) was submitted.                                                       |
| `presented` | The question was shown.                                                                                 |

When a respondent changes their mind, each remaining pick is ordered by when it was last made. The picks in the order shown are `[for c in Q1.shown : c if contains(Q1.value, c.value)]`. There is no top-level `otherText`; read `Q1.selected[0].otherText` or `[for c in Q1.selected : c.otherText]`.

## Contract details

See the [complete answer contract](../../docs/checkbox.md) and [output schema](../outputs/checkbox.json) for null/empty states, count rules and configuration-aware validation.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#checkbox).
- [Complete normalized input schema](../schemas/checkbox.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/checkbox-answer.osl).
