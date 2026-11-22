# `radioGrid` — Pick one column in each row

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Asks one question across several rows; each row holds one pick from the columns, as a [`radio`](radio.md) does.

## Inputs

Configure a nonempty `prompt`, `rows` and `columns`, optional `rowOrder` and `columnOrder`, boolean validation predicates and shared input behavior.

```hcl
radioGrid "taste" {
  prompt   = "How do you rate each flavour?"
  rows     = [
    { value = "sweet", label = "Sweet", leftLabel = "Too little", rightLabel = "Too much" },
    { value = "sour", label = "Sour", leftLabel = "Too little", rightLabel = "Too much" }
  ]
  columns  = [
    { value = 1, label = "Poor" },
    { value = 2, label = "Good" },
    { value = 9, label = "Don't know", locked = true }
  ]
  rowOrder = "shuffle"
}
```

`rows` and `columns` are each a literal list of entries and groups or an expression, following the [choices](radio.md#choices) rules: values are typed and unique across the list, groups included, and group keys are unique. An entry is `{ value, label }` with optional `locked` and `when`; a group is `{ key, label, order, locked, choices }`. A row may also carry `leftLabel` and `rightLabel`, the wording at its two ends, so a semantic differential has its own pair on each line. A column may carry `terminate`, in the same two forms as on a [choice](radio.md#choices): `true`, or `{ outcome, message }` with both fields optional. A respondent who picks that column in any row exits, with the outcome it names or the built-in `screenOut`. A row takes no `terminate`. Any other entry setting is an unknown attribute. `rowOrder` and `columnOrder` are each one of `shuffle`, `alphabetical`, `rotate` and `flip`, and work as a question's `order` does. A `when` on a row or column cannot depend on the grid's own answer. "Don't know" is a column; a `radioGrid` has no opt-out.

| Setting                  | Meaning                                                                       |
| ------------------------ | ----------------------------------------------------------------------------- |
| `columnMin`, `columnMax` | Fewest and most rows that pick each column, such as cards per category.       |
| `messages`               | Wording for the failures `required` (a row left blank) and `range` (columns). |

`columnMin` is a whole number of at least 0 and `columnMax` of at least 1; `columnMin` must not exceed `columnMax`, and a `columnMin` larger than the number of literal rows is a `low` finding, as is a literal `columns` list with fewer than two columns.

[Shared input behavior](../../docs/input-behavior.md) defines `when`, `default`, `disabled` and `autoSet`. A field this page does not list is an unknown attribute on this element.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated in a [translation file](../language.md#translations), as `rows.<value>.label`, `rows.<value>.leftLabel`, `rows.<value>.rightLabel`, `columns.<value>.label`, `columns.<value>.terminate.message`, a group's `rows.<key>.label` or `columns.<key>.label`, and `messages.<failure>`.

## Card sorts

A card sort collects the same data as a grid: each card is a row and each category a column. Write it as a `radioGrid` when a card goes in one category, with the annotation `"osl/widget" = "cardSort"`, or as a [`checkboxGrid`](checkboxGrid.md) when a card may go in several. `columnMin` and `columnMax` bound the cards per category. Options for the widget go in the annotation's object form, such as `"osl/widget" = { name = "cardSort", props = { columns = 2 } }`. The widget name is a recommendation the verifier does not check; a host without a card-sort widget shows an ordinary grid and collects the same answer.

## Outputs and dependencies

| Output      | What it is                                                                                                        |
| ----------- | ----------------------------------------------------------------------------------------------------------------- |
| `value`     | A record of the picked column value of each row, keyed by row value: `taste.value["sweet"]`. A blank row is null. |
| `selected`  | A record of the picked column of each row as `{ value, label }`: `taste.selected["sweet"].label`.                 |
| `rows`      | Its rows and row groups in the order written, with their settings.                                                |
| `columns`   | Its columns and column groups in the order written, with their settings.                                          |
| `answered`  | An answer was submitted.                                                                                          |
| `presented` | The question was shown.                                                                                           |

`value` and `selected` are null before submission. A row is read by its value, never by position. The member set is closed: any other member is an error.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#radiogrid).
- [Complete normalized input schema](../schemas/radioGrid.json) and [output schema](../outputs/radioGrid.json). Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/grids.osl).
