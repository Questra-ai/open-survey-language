# `table` — Look up reference data

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Rows of reference data that expressions look things up in.

## Inputs

Supply inline `rows`, or `from = file("customers.csv")` to read the table from a
[stored file](../language.md#files), with `sheet` where the file is a workbook.
Exactly one of `rows` and `from` is required. `from` takes a `file("name")` call
with a fixed name (no `${...}` slots); the normalized resource stores the name.

```hcl
table "customers" {
  from    = file("customers.csv")
  columns = { id = "text", segment = "text", visits = "number" }
}
```

`columns` is optional. It declares the columns the table has and each one's type: `text`, `number` or `boolean`. When it is declared, every column name a lookup writes as a string literal is checked against it, without opening the file, and inline rows may hold only declared columns, each of its declared type (a row may leave a column out, as a file may leave a cell empty). The host checks an attached file against the declaration. A table has no key column: whoever attaches a file checks it for duplicates.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic.

## Outputs and dependencies

None. A table is read through the `lookup`, `lookupRow`, `lookupRows`, `column` and `rows` functions, whose match and return columns are chosen at the call site. `rows()` and `column()` are for small reference tables; a host may refuse them on a large file. A file of respondent data is read by key for one respondent, never loaded whole, and may hold personal data. The host reads the named file; the language checks only its name and the declared columns.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#table).
- [Complete normalized input schema](../schemas/table.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
