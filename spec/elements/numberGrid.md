# `numberGrid` — A number in each cell

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Asks one question across several rows; each cell holds a number, as a [`number`](number.md) does.

## Fields

Configure a nonempty `prompt` and `rows`, and optionally `columns`, `rowOrder` and `columnOrder`. These follow the [`radioGrid`](radioGrid.md#fields) rules, except that `columns` may be left out: each row then holds one cell. That is how "share 100 points between these brands" is written.

```hcl
choiceList "brands" {
  choices = [{ value = "acme", label = "Acme" }, { value = "bolt", label = "Bolt" }]
}

numberGrid "points" {
  prompt    = "Share 100 points between the brands."
  rows      = brands.choices
  integer   = true
  min       = 0
  columnSum = 100
  suffix    = "points"
}
```

| Setting            | Meaning                                                                                                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `integer`          | Only whole numbers are allowed in each cell.                                                                                                                              |
| `min`, `max`       | The smallest and largest number allowed in each cell, as number literals.                                                                                                 |
| `rowSum`           | What the cells of each row must add up to: a number or an expression. It needs `columns`.                                                                                 |
| `columnSum`        | What the cells of each column must add up to; without `columns`, what all the cells add up to.                                                                            |
| `prefix`, `suffix` | Wording shown before and after each cell, such as `"$"` or `"%"`. [Plain text](../language.md#plain-text), translatable.                                                  |
| `optOut`           | One list of `{ value, label }` opt-outs for the whole question, as on [`number`](number.md).                                                                              |
| `messages`         | Wording for the failures `required` (a blank cell), `range` (a cell outside `min` and `max`) and `sum` (a row or column that does not add up to `rowSum` or `columnSum`). |

`min` must not exceed `max`; with `integer = true`, `min`, `max`, and a `rowSum` or `columnSum` written as a number, must be whole numbers. `rowSum` and `columnSum` are each a number or an expression that gives one, such as an earlier answer (`rowSum = budget.value`); an expression is type-checked as a number and its references follow the ordinary scope rules. Ticking an opt-out clears and disables every cell, skips validation and satisfies a required question; one opt-out is recorded for the question. There is no opt-out per row: a respondent who knows some rows and not others leaves the unknown rows blank, which needs `optional = true`.

[Initial values, editability and auto-set](../language.md#initial-values-editability-and-auto-set) defines `default`, `disabled` and `autoSet`; `when` shows the question only while it holds; `instructions`, `optional`, `validation` and `confirmation` are as on every question. A field this page does not list is an unknown attribute on this element; a grid has no `placeholder`.

Like every element, it accepts [`annotations`](../language.md#annotations). Its human-readable fields are translated in a [translation file](../language.md#translations), keyed as on [`radioGrid`](radioGrid.md#fields), plus `prefix`, `suffix` and `optOut.<value>.label`.

## Outputs

`prompt` returns the [last wording shown](../language.md#presented-wording), or null if never shown.

| Output           | What it is                                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `value`          | The numbers of each row, keyed by row value: a record keyed by column value (`spend.value["food"]["week"]`), or, without `columns`, the row's one number. A blank cell is null. |
| `optOut`         | The value of the opt-out the respondent ticked, or null; when it is set, `value` is null.                                                                                       |
| `rows`           | Its rows and row groups in the order written, with their settings.                                                                                                              |
| `columns`        | Its columns and column groups in the order written. Only on a grid that declares `columns`.                                                                                     |
| `answered`       | An answer or an opt-out was submitted.                                                                                                                                          |
| `presented`      | The question was shown; false also for an answer recorded by `autoSet`.                                                                                                         |
| `elapsedSeconds` | Seconds spent on the screen showing this element from render to submission across visits; null when not presented or not submitted.                                             |

`value` is null before submission. Numbers are typed `integer` when `integer = true` and `number` otherwise. The member set is closed: any other member is an error.

## Reference

- [Fields, outputs and mapping](../fields.md#numbergrid).
- [Normalized schema](../schemas/numberGrid.json) and [output schema](../outputs/numberGrid.json).
- [Example](../../examples/grids.osl).
