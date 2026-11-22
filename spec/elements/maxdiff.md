# `maxdiff` — Choose most and least

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

One screen of a MaxDiff: the respondent sees a set of items and picks the one that matters most and the one that matters least.

## Inputs

```hcl
maxdiff "priorities" {
  prompt     = "Which of these matters most to you, and which matters least?"
  set        = claimTask.item
  items      = claims.choices
  mostLabel  = "Most important"
  leastLabel = "Least important"
}
```

`set` is required: an expression for the rows of the current task, usually the current item of a [`forEach`](forEach.md) (`claimTask.item`) over an [`assign`](assign.md)'s `tasks`. `items` is required: the list the design's numbers refer to, each entry `{ value, label }` with unique values, written out or produced by an expression such as `claims.choices`. The design carries the numbers and the survey carries the wording, so the wording is translated here. `mostLabel` and `leastLabel` are required and name the two judgments.

The order of the items on each screen comes from the design, which is balanced by position, so the element has nothing to order. A best-worst screen is always answered by the respondent: it takes no `optional`, `default`, `disabled` or `autoSet`. A follow-up such as an anchoring question is an ordinary question after the `maxdiff` inside the loop, or a grid after the loop.

It accepts `prompt`, `instructions`, `validation` (rules written as expressions) and `messages`, whose only key is `required`. A field this page does not list is an unknown attribute on this element.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated in a [translation file](../language.md#translations): `prompt`, `instructions`, `mostLabel`, `leastLabel`, `items.<value>.label` and `messages.required`. An item written literally inside an `items` expression, such as the one in `concat(claims.choices, [{ value = 9, label = "Something else" }])`, is translated by the same key; an item from a shared list is translated where the list is written.

## Outputs and dependencies

| Output      | What it is                                                                                           |
| ----------- | ---------------------------------------------------------------------------------------------------- |
| `most`      | The item picked as most, as `{ value, label }` from `items`; null when the screen was not answered.  |
| `least`     | The item picked as least, as `{ value, label }` from `items`; null when the screen was not answered. |
| `answered`  | An answer was submitted.                                                                             |
| `presented` | The screen was shown.                                                                                |

There is no `value`: it would duplicate `most` and `least`. Outside the loop, read every screen's answer through the loop, for example `[for answer in claimTask.priorities : answer.most.value]`.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#maxdiff).
- [Complete normalized input schema](../schemas/maxdiff.json) and [output schema](../outputs/maxdiff.json). Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/research.osl).
