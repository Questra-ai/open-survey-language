# `quota` — Limit completes by cell

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Named cells, each with a condition and a limit. Respondents who complete and
match a cell are counted against it.

## Fields

```hcl
radio "S2" {
  prompt  = "Which best describes you?"
  choices = [{ value = 1, label = "A man" }, { value = 2, label = "A woman" }, { value = 3, label = "Another way" }]
}

outcome "quotaFull" {
  disposition = "overQuota"
  message     = "Thank you. We have heard from enough people like you."
}

quota "gender" {
  outcome = quotaFull

  cell "male" {
    when  = S2.value == 1
    limit = 500
  }
  cell "female" {
    when  = S2.value == 2
    limit = 500
  }
}
```

Each `cell` block has a name, a `when` and a required `limit`: the number of
completes the cell takes. A quota has at least one cell; cell names are unique
within it and none is called `cells`. Limits are counts; a percentage is
turned into a count when the quota is written. Grouping respondents without a
limit is not a quota but a [`var`](var.md) with `choices`.

`outcome` is optional and names an [`outcome`](outcome.md) whose disposition
is `overQuota`: the [built-in](outcome.md#built-in-outcomes) `overQuota`
(`outcome = overQuota`) or a declared one, such as `quotaFull` above. Naming
an outcome with another disposition is an error. By default, with it, a respondent who
matches a full cell ends over quota, with that outcome. A quota has no message
of its own, so they read the declared outcome's message, else
[`metadata.defaultOutcomes`](metadata.md#default-outcomes)`.overQuota.message`,
else the host's own wording. Without
it, the quota counts but never ends anyone, and whether a cell is full can be
read to route. The quota's own `when` limits who is eligible for any of its
cells.

With `method = "leastFill"`, choose **one** matching positive-limit cell by
the lowest fraction of its limit filled (credited completes divided by limit).
Compare unrounded fractions and draw uniformly among ties. With an outcome,
only open matches compete; take that outcome if all matches are full.
Without an outcome, continue to choose even above 100%. A zero-limit cell
is always full and cannot receive an assignment in this mode. With only
zero-limit matches and no outcome, continue without assigning a cell.
The assignment is made at the quota and kept on replay. Credit only that
cell, once, on completion. In this mode `cells` contains its name, or is
empty when none was assigned. Simultaneous arrivals may see the same totals.

A respondent who matches no cell carries on, uncounted. Every host behaves
this way; a study that wants such respondents removed says so with a
[`terminate`](terminate.md). A quota takes effect where it is written in the
survey's [order](../language.md#pages-groups-and-survey-order).

Like every element, it accepts [`annotations`](../language.md#annotations).
It has no human-readable fields.

## Outputs

| Output                | What it is                                                                     |
| --------------------- | ------------------------------------------------------------------------------ |
| `<quota>.<cell>.full` | True once that cell has reached its `limit`.                                   |
| `<quota>.cells`       | The matching cell names, or the single assigned name (if any) with least fill. |

The counts themselves belong to the host's quota service. Only completes are
counted.

## Reference

- [Fields, outputs and mapping](../fields.md#quota), the
  [normalized schema](../schemas/quota.json) and the
  [output schema](../outputs/quota.json).
- [all-resources.osl](../../examples/all-resources.osl).
