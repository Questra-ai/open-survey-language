# `rank` — Rank options

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects an ordered ranking of choices.

## Inputs

Declare a `prompt`, `choices` and optional `min`/`max` bounds on how many choices must be ranked: "rank your top 3" is `min = 3, max = 3`. `choices`, `order` and the per-choice settings follow the [shared choice rules](radio.md#choices), except that a ranked choice takes neither `exclusive` nor `terminate`; `locked`, `when` and `otherSpecify` are allowed. Ties are not part of the language.

`messages` accepts `required` (nothing ranked) and `range` (fewer ranked choices than `min` or more than `max`). Any other key is an error. See [`messages`](../language.md#typed-inputs-and-validation).

A list carried forward from an earlier question limits the ranking to relevant options, for example `choices = [for c in Q1.shown : c if contains(Q1.value, c.value)]`.

[Shared input behavior](../../docs/input-behavior.md) defines `when`, `default`, `disabled` and `autoSet`. Consult this kind’s schema for accepted configuration; input fields are not universal.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated in a [translation file](../language.md#translations), including `messages.<failure>`.

## Outputs and dependencies

| Output      | What it is                                                                                        |
| ----------- | ------------------------------------------------------------------------------------------------- |
| `value`     | The ranked values in rank order, or null.                                                         |
| `selected`  | The ranked choices as `{ value, label, otherText }` records, in rank order; `[]` when unanswered. |
| `choices`   | Its choices and groups in the order written, with their settings.                                 |
| `shown`     | Its choices in the order this respondent saw them, groups opened in place.                        |
| `answered`  | A ranking was submitted.                                                                          |
| `presented` | The question was shown.                                                                           |

Two orders exist on this element: the order choices are presented in (`order`, `shown`) and the order the respondent ranks them in (`value`, `selected`).

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#rank).
- [Complete normalized input schema](../schemas/rank.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Output schema](../outputs/rank.json).
- [Complete synthetic example](../../examples/all-resources.osl).
