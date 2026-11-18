# `table` — Look up tabular data

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Declares rectangular data for expression lookups.

## Inputs

Supply inline `rows`, or `from = file("brands.csv")` to read the table from a
[stored file](../language.md#files), with `sheet` where the file is a workbook.
Exactly one of `rows` and `from` is required. `from` takes a `file("name")` call
with a fixed name (no `${...}` slots); the normalized resource stores the name.
Match columns are chosen by lookup calls.

```hcl
table "brandSegments" {
  from  = file("vehicle-brands.xlsx")
  sheet = "Brands"
}
```

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

Use registered `lookup`, `lookupRow`, `lookupRows`, `column` and `rows` functions. A table does not supply an ordinary respondent `value` member. The host reads the named file and validates its type and contents; the language checks only the name.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#table).
- [Complete normalized input schema](../schemas/table.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
