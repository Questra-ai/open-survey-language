# `table` — Look up reference data

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Rows of reference data that expressions look things up in.

## Fields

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

`columns` is optional. It declares the columns the table has and each one's type: `text`, `number` or `boolean`. When it is declared, every column name a lookup writes as a string literal, and every column read from a row (`row.code`), is checked against it, without opening the file, and inline rows may hold only declared columns, each of its declared type (a row may leave a column out, as a file may leave a cell empty). An inline cell is a string, a number, a boolean or null written as it is: an expression, such as `id = city.value`, is an error. The host checks an attached file against the declaration. A table has no key column: whoever attaches a file checks it for duplicates.

A row holds only the columns its table declares, wherever the row is read: from
`rows`, `lookupRow` or `lookupRows`, in a `for`, a loop or a `var`, or in text
inside one, such as `label = "Store ${c.city}"`.

```hcl invalid low
table "cities" {
  from    = file("cities.csv")
  columns = { city = "text", region = "number" }
}

param "region" {
  type = "number"
}

var "nearby" {
  # error: the column is `region`
  expression = [for c in rows(cities) : c.city if c.region_code == region.value]
}
```

When a row may come from several tables, a column that at least one of them
declares is accepted. A column of a table that does not declare its columns is
not checked.

Like every element, it accepts [`annotations`](../language.md#annotations).

## Research designs

A research design, the versions of a MaxDiff or a conjoint and the tasks in
each, is data held in a table. The language never builds one: it is built
before fielding, outside the survey. A supplied design is attached as a file;
a generated one is produced by whatever tool builds it. Every host fields the
identical design, and analysis always has it.

```hcl
table "claimDesign" {
  from    = file("claim-design.csv")
  columns = { version = "number", task = "number", item = "number" }
}

pick "claimSet" {
  from = claimDesign.versions
}
```

A design table has a `version` column, a `task` column, and then one row per
thing shown in that task:

- for a MaxDiff, one row per item shown, holding the item's value as the
  [`maxdiff`](maxdiff.md) question's `items` declare it;
- for a conjoint, one row per profile shown, with a column per attribute named
  by the attribute's `name` and holding one of its levels' values, as the
  [`conjoint`](conjoint.md) question's `attributes` declare them.

Other columns, such as a profile's number within its task, may be there too.
A table whose columns include `version` and `task` offers `.versions`, the
design one version at a time, and a [`pick`](pick.md) gives each respondent
one of them. When the table declares `columns` without `version` and `task`,
reading `.versions` is an error; a table that does not declare its columns
offers it, and whoever attaches the file checks that the columns are there.
The rows a file holds are the host's to check.

**The design's values are the question's values.** Every value in a design
must be a value the question that shows it declares: every item in a MaxDiff
design is a `value` in the `maxdiff`'s `items`; every attribute column matches
an attribute `name` of the `conjoint`, and every value in it is one of that
attribute's levels. An item or level declared but never used in the design is
worth a warning. Whoever attaches, generates or compiles the design checks
this; the verifier never reads a design file.

## Outputs

| Output     | What it is                                                                                                                                                                                                                         |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `versions` | The design, one record per version in the order the versions first appear: `{ version, tasks }`, where `tasks` holds the version's rows grouped by task in task order. Only on a table whose columns include `version` and `task`. |

A table is otherwise read through the `lookup`, `lookupRow`, `lookupRows`, `column` and `rows` functions, whose match and return columns are chosen at the call site. `rows()` and `column()` are for small reference tables; a host may refuse them on a large file. A file of respondent data is read by key for one respondent, never loaded whole, and may hold personal data. The host reads the named file; the language checks only its name and the declared columns.

## Reference

- [Fields, outputs and mapping](../fields.md#table).
- [Normalized schema](../schemas/table.json) and the
  [output schema](../outputs/table.json).
- [Example](../../examples/all-resources.osl).
