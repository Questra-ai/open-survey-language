# `textGrid` — Text in each cell

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Asks one question across several rows; each cell holds text, as a [`text`](text.md) does.

## Inputs

Configure a nonempty `prompt` and `rows`, and optionally `columns`, `rowOrder` and `columnOrder`. These follow the [`radioGrid`](radioGrid.md#inputs) rules, except that `columns` may be left out: each row then holds one cell.

```hcl
textGrid "contacts" {
  prompt    = "Who would you ask for advice?"
  rows      = [{ value = "first", label = "First" }, { value = "second", label = "Second" }]
  columns   = [{ value = "name", label = "Name" }, { value = "email", label = "Email" }]
  maxLength = 80
  optional  = true
}
```

| Setting                  | Meaning                                                                                                    |
| ------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `minLength`, `maxLength` | The shortest and longest text allowed in each cell.                                                        |
| `format`                 | `email`, `phone` or `url`: the form every cell must take.                                                  |
| `pattern`                | A pattern every cell must match, in the [portable subset](../language.md#patterns).                        |
| `optOut`                 | One list of `{ value, label }` opt-outs for the whole question, as on [`text`](text.md).                   |
| `messages`               | Wording for the failures `required` (a blank cell), `length` and `format` (failing `format` or `pattern`). |

`minLength` must not exceed `maxLength`. A pattern outside the portable subset is a `low` finding. Ticking an opt-out clears and disables every cell, skips validation and satisfies a required question; one opt-out is recorded for the question. There is no opt-out per row: a respondent who knows some rows and not others leaves the unknown rows blank, which needs `optional = true`.

[Shared input behavior](../../docs/input-behavior.md) defines `when`, `default`, `disabled` and `autoSet`. A field this page does not list is an unknown attribute on this element; a grid has no `placeholder`.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated in a [translation file](../language.md#translations), keyed as on [`radioGrid`](radioGrid.md#inputs), plus `optOut.<value>.label`.

## Outputs and dependencies

| Output      | What it is                                                                                                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `value`     | The text of each row, keyed by row value: a record keyed by column value (`contacts.value["first"]["email"]`), or, without `columns`, the row's one text. A blank cell is null. |
| `optOut`    | The value of the opt-out the respondent ticked, or null; when it is set, `value` is null.                                                                                       |
| `rows`      | Its rows and row groups in the order written, with their settings.                                                                                                              |
| `columns`   | Its columns and column groups in the order written. Only on a grid that declares `columns`.                                                                                     |
| `answered`  | An answer or an opt-out was submitted.                                                                                                                                          |
| `presented` | The question was shown; false also for an answer recorded by `autoSet`.                                                                                                         |

`value` is null before submission. The member set is closed: any other member is an error.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#textgrid).
- [Complete normalized input schema](../schemas/textGrid.json) and [output schema](../outputs/textGrid.json). Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/grids.osl).
