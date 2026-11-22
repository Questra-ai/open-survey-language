# `quota` — Limit completes by cell

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Named cells, each with a condition and a limit. Respondents who complete and match a cell are counted against it.

## Inputs

```hcl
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

Each `cell` block has a name, a `when` and a required `limit`: the number of completes the cell takes. A quota has at least one cell; cell names are unique within it and none is called `cells`. Limits are counts; a percentage is turned into a count when the quota is written. Grouping respondents without a limit is not a quota but a [`var`](var.md) with `choices`.

`outcome` is optional and names a declared [`outcome`](outcome.md) whose disposition is `overQuota`. With it, a respondent who matches a full cell ends with that outcome. Without it, the quota never ends anyone, but whether a cell is full can be read to route. The quota's own `when` limits who is eligible for any of its cells.

A respondent who matches no cell carries on, uncounted. Every host must behave this way; a study that wants such respondents removed says so with a [`terminate`](terminate.md).

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic.

## Outputs and dependencies

- `<quota>.<cell>.full`: true once that cell has reached its `limit`.
- `<quota>.cells`: the names of the cells this respondent matched.

The counts themselves belong to the host's quota service. Only completes are counted.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#quota).
- [Complete normalized input schema](../schemas/quota.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
