# `checkboxGrid` — Pick several columns in each row

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Asks one question across several rows; each row holds one or more picks from the columns, as a [`checkbox`](checkbox.md) does.

## Fields

Configure a nonempty `prompt`, `rows` and `columns`, optional `rowOrder` and `columnOrder`, boolean `validation` predicates, `confirmation` prompts and shared input behavior (`instructions`, `optional`, `default`, `disabled`, `autoSet`). `rows`, `columns` and the two orders follow the [`radioGrid`](radioGrid.md#fields) rules. A column may also be `exclusive`: picking it clears the row's other picks, which is how "None of these" is written in each row. A column may carry `terminate` as on `radioGrid`: a respondent who picks it in any row exits.

```hcl
choiceList "brands" {
  choices = [{ value = "acme", label = "Acme" }, { value = "bolt", label = "Bolt" }]
}

checkboxGrid "seen" {
  prompt  = "Where have you seen each brand?"
  rows    = brands.choices
  columns = [
    { value = "tv", label = "TV" },
    { value = "web", label = "Online" },
    { value = "none", label = "Nowhere", exclusive = true, locked = true }
  ]
  max     = 2
}
```

| Setting                  | Meaning                                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------- |
| `min`, `max`             | Fewest and most picks in each row. `min` defaults to 1; only `optional = true` permits a row with none. |
| `columnMin`, `columnMax` | Fewest and most rows that pick each column, such as cards per category.                                 |
| `messages`               | Wording for the failures `required` (a row left blank) and `range` (the counts above).                  |

Each count is a whole number; `min` and `max` are at least 1, `columnMin` at least 0 and `columnMax` at least 1. `min` must not exceed `max`, nor `columnMin` `columnMax`, and a `columnMin` larger than the number of literal rows is a `low` finding. "Don't know" is a column; a `checkboxGrid` has no opt-out.

[Initial values, editability and auto-set](../language.md#initial-values-editability-and-auto-set) defines `default`, `disabled` and `autoSet`; `when` shows the question only while it holds. A field this page does not list is an unknown attribute on this element.

Like every element, it accepts [`annotations`](../language.md#annotations). Its human-readable fields are translated in a [translation file](../language.md#translations), keyed as on [`radioGrid`](radioGrid.md#fields).

## Card sorts

A card sort in which a card may go in several categories is a `checkboxGrid` with the annotation `"osl/widget" = "cardSort"`; each card is a row and each category a column. `columnMin` and `columnMax` bound the cards per category and `min` and `max` the categories per card. The widget name is a recommendation the verifier does not check; a host without a card-sort widget shows an ordinary grid and collects the same answer. See [`radioGrid`](radioGrid.md#card-sorts) for a card in one category.

## Outputs

`prompt` returns the [last wording shown](../language.md#presented-wording), or null if never shown.

| Output           | What it is                                                                                                                          |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `value`          | A record of the picked column values of each row, in the order picked, keyed by row value: `seen.value["acme"]`. A blank row is []. |
| `selected`       | A record of the picked columns of each row as `{ value, label }` records, in the order picked: `seen.selected["acme"]`.             |
| `rows`           | Its rows and row groups in the order written, with their settings.                                                                  |
| `columns`        | Its columns and column groups in the order written, with their settings.                                                            |
| `answered`       | An answer was submitted.                                                                                                            |
| `presented`      | The question was shown.                                                                                                             |
| `elapsedSeconds` | Seconds spent on the screen showing this element from render to submission across visits; null when not presented or not submitted. |

`value` and `selected` are null before submission. Each remaining pick in a row is ordered by when it was last made. The member set is closed: any other member is an error.

## Reference

- [Fields, outputs and mapping](../fields.md#checkboxgrid).
- [Normalized schema](../schemas/checkboxGrid.json) and [output schema](../outputs/checkboxGrid.json).
- [Example](../../examples/grids.osl).
