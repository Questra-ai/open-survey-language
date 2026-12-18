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
within it and none is called `cells`. A limit can be a count or a share of another
cell’s planned count. Grouping respondents without a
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

## Planned targets

```hcl
quota "recruitment" {
  period = "week"
  cell "combined" {
    when  = true
    limit = 1000
  }
}

quota "ratings" {
  period = "week"
  cell "share" {
    when  = true
    limit = { percent = 8, of = recruitment.combined.limit }
  }
  cell "fixed" {
    when  = true
    limit = 80
  }
}
```

Both rating cells initially have a target of 80. Editing `combined` to 1,250
changes `ratings.share.limit` to 100 and leaves `ratings.fixed.limit` at 80.
The [full example](../../fixtures/quota-targets.osl) also has a separate
study total and a quarterly quota. Each respondent can credit several matching
cells, including the recruitment cell. The reference supplies only the planned
count. Write eligibility explicitly in `when`, even when the base has its own
filter. Actual responses never enter this calculation.

- A fixed limit is an integer from 0 through 9,007,199,254,740,991. A share
  has exactly two fields. `percent` is a decimal from 0 through 100 inclusive
  with at most six fractional digits. `of` is an unquoted reference of the
  form `quotaName.cellName.limit`. The normalized program stores the traversal
  as text and preserves the percentage. Serialization restores the bare traversal.
- Resolve against a unique visible quota cell, including forward references.
  Missing or ambiguous bases, other kinds or members, self-references and
  cycles are errors, even at 0%. A known base of zero is valid.
- Multiply the base's resolved integer by the exact decimal percentage, divide
  by 100 and round to the nearest integer, ties up. For example, 8.5% of 100
  gives 9. A further 50% of that cell gives 5. The result stays within the
  safe integer range because a share cannot exceed its base. Each cell rounds
  independently. Two halves of 5 each give 3. Shares may overlap and need
  neither sum to 100% nor exhaust a sample. Use an explicit integer for a
  separately specified hard cap.
- The owning quota always controls the counter. A monthly quota taking 10%
  of a weekly target of 1,000 has a target of 100 per month. There is no
  conversion between periods. A whole-study quota may also use a percentage.
  Use the resulting integer for `.full`, enforcement and `leastFill`.
  The share of the plan and the fraction already filled are independent.

## Calendar periods

Omit `period` for one set of counters for the study, including an independently
launched wave. For continuous fieldwork choose one of the following strings
on each quota. The host defines and records one fieldwork time zone for the
run. Use the local calendar date at first interview entry, with boundaries
at local midnight. A boundary belongs to the new period.

| `period`    | Counter identity                                                     |
| ----------- | -------------------------------------------------------------------- |
| `"day"`     | Gregorian year, month and day                                        |
| `"week"`    | ISO week-year and ISO week number, starting Monday                   |
| `"month"`   | Gregorian year and month                                             |
| `"quarter"` | Gregorian year and quarter, starting January, April, July or October |
| `"year"`    | Gregorian year                                                       |

Keep the entry periods on replay and resume. Use the same counters for reads
of `.full`, enforcement, assignment, `.cells` and credit at completion. Entry
reserves no capacity. Retain earlier counts for late credit. A new period
starts with zero credits and the full planned target, with no carryover.
A host unable to maintain independent counters must report that limitation
before fielding. It must never reuse a previous year's counters.

For a weekly and quarterly quota in the same study, these entries use the
following counters in the fieldwork time zone.

| Entry date     | Week     | Quarter | Effect                                                |
| -------------- | -------- | ------- | ----------------------------------------------------- |
| Wed 2026-12-30 | 2026-W53 | 2026-Q4 | Opening midweek leaves both targets intact.           |
| Fri 2027-01-01 | 2026-W53 | 2027-Q1 | The quarter changes within the same ISO week.         |
| Mon 2027-01-04 | 2027-W01 | 2027-Q1 | The week changes and keeps the new quarter's credits. |

An interview begun on Wednesday and completed after resuming on Monday
credits 2026-W53 and 2026-Q4 once. An interview first entered on Monday
uses 2027-W01 and 2027-Q1.

A period repeats a single plan until fieldwork closes. Opening and closing
are host operations. A 13-week plan schedules no automatic stop. A calendar
key alone cannot select 13 different targets in sequence. Rolling windows,
launch-relative intervals and custom fiscal calendars are outside this model.

## Compatibility

Existing integer-only quotas keep their meaning. Readers of the normalized
program must accept both limit forms. Hosts can use `resolveQuota(program, quota)`
on a validated program for an integer view and keep the original for editing.
Older readers need an upgrade before using shares or calendar counters.

## Outputs

| Output                 | What it is                                                                     |
| ---------------------- | ------------------------------------------------------------------------------ |
| `<quota>.<cell>.full`  | True once that cell has reached its `limit`.                                   |
| `<quota>.<cell>.limit` | The resolved planned integer, independent of current responses.                |
| `<quota>.cells`        | The matching cell names, or the single assigned name (if any) with least fill. |

The counts themselves belong to the host's quota service. Only completes are
counted.

## Reference

- [Fields, outputs and mapping](../fields.md#quota), the
  [normalized schema](../schemas/quota.json) and the
  [output schema](../outputs/quota.json).
- [all-resources.osl](../../examples/all-resources.osl).
