# `assign` — Give a respondent a version of a design

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Gives each respondent one version of a research design and that version's
tasks, for a MaxDiff, a conjoint or any other repeated exercise.

## Fields

```hcl
radio "S5" {
  prompt  = "Do you buy cleaning products for your home?"
  choices = [{ value = 1, label = "Yes" }, { value = 2, label = "No" }]
}

choiceList "claims" {
  choices = [
    { value = 1, label = "Removes tough stains" },
    { value = 2, label = "Safe on every surface" },
    { value = 3, label = "Leaves no streaks" },
    { value = 4, label = "Pleasant scent" }
  ]
}

table "claimDesign" {
  from    = file("claim-design.csv")
  columns = { version = "number", task = "number", item = "number" }
}

assign "claimSets" {
  design = claimDesign
  when   = S5.value == 1
}

forEach "claimTask" {
  over = claimSets.tasks

  maxdiff "priorities" {
    prompt     = "Which of these matters most to you, and which matters least?"
    set        = claimTask.item
    items      = claims.choices
    mostLabel  = "Most important"
    leastLabel = "Least important"
  }
}
```

`design` is required and names a declared [`table`](table.md) as a reference,
without quotes. `when` limits who is assigned; a respondent for whom it is
false gets no version. Nothing else is accepted: the element assigns a design,
it never builds one.

The design is data. It is built before fielding, outside the survey, and held
in the table: a supplied design is attached as a file; a generated one is
produced by whatever tool builds it. Every host fields the identical design,
and analysis always has it.

### The design's layout

A design table has a `version` column, a `task` column, and then one row per
thing shown in that task:

- for a MaxDiff, one row per item shown, holding the item's value as the
  [`maxdiff`](maxdiff.md) question's `items` declare it;
- for a conjoint, one row per profile shown, with a column per attribute named
  by the attribute's `name` and holding one of its levels' values, as the
  [`conjoint`](conjoint.md) question's `attributes` declare them.

When the table declares `columns`, they must include `version` and `task`;
otherwise it is an error. The other columns, and the rows a file holds, are
the host's to check.

### Rules for whoever fields the survey

These rules bind any host that runs the survey. The verifier checks only the
survey's own text and never reads a design file, so they are not verifier
findings.

- **Least fill.** A version is always chosen by least fill: a respondent is
  given the version with the lowest count, which keeps the design's balance in
  the data. A version's count rises when a respondent assigned to it completes
  the survey. It is not a setting.
- **The design's values are the question's values.** Every value in a design
  must be a value the question that shows it declares: every item in a MaxDiff
  design is a `value` in the `maxdiff`'s `items`; every attribute column
  matches an attribute `name` of the `conjoint`, and every value in it is one
  of that attribute's levels. An item or level declared but never used in the
  design is worth a warning. Whoever attaches, generates or compiles the design
  checks this.

Like every element, it accepts [`annotations`](../language.md#annotations). It
has no human-readable fields.

## Outputs

| Output    | What it is                                                                                                                                   |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `version` | The version this respondent was given, from the design's `version` column; null when the respondent was not assigned.                        |
| `tasks`   | The design's rows for that version, grouped by task in task order: one list per task, each holding that task's rows. `[]` when not assigned. |

A row is a record of column to cell. When the table declares `columns`, a
row's fields and their types are known and a read of an undeclared column is an
error; otherwise any column may be read. A `forEach` over `tasks` shows one
screen per task, as above.

## Reference

- [Fields, outputs and mapping](../fields.md#assign), the
  [normalized schema](../schemas/assign.json) and the
  [output schema](../outputs/assign.json).
- [research.osl](../../examples/research.osl).
