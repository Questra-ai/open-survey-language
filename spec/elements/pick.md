# `pick` — Give a respondent some items from a list

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Gives each respondent some items from a list: products to evaluate, concepts
to rate, or one version of a research design for a MaxDiff, a conjoint or any
other repeated exercise. Its output is always a list.

## Fields

```hcl
radio "ageBracket" {
  prompt  = "How old are you?"
  choices = [{ value = 1, label = "Under 35" }, { value = 2, label = "35 or over" }]
}

radio "gender" {
  prompt  = "Which of these describes you?"
  choices = [{ value = 1, label = "Woman" }, { value = 2, label = "Man" }, { value = 3, label = "Another way" }]
}

checkbox "brands" {
  prompt  = "Which of these brands have you bought in the last month?"
  choices = [{ value = 1, label = "Acme" }, { value = 2, label = "Bolt" }, { value = 3, label = "Cask" }]
}

choiceList "products" {
  choices = [
    { value = 1, label = "Spring Fresh" },
    { value = 2, label = "Ocean Breeze" },
    { value = 3, label = "Lemon Zest" },
    { value = 4, label = "Lavender Calm" },
    { value = 5, label = "Unscented" }
  ]
}

pick "productPool" {
  from      = products.choices
  count     = 2
  balanceOn = [ageBracket.value, gender.value, contains(brands.value, 3)]
}

forEach "product" {
  over = productPool.value

  radio "liking" {
    prompt  = "How much do you like ${product.item.label}?"
    choices = [{ value = 1, label = "Not at all" }, { value = 2, label = "Somewhat" }, { value = 3, label = "A lot" }]
  }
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

pick "claimSet" {
  from = claimDesign.versions
}

forEach "claimTask" {
  over = claimSet.value[0].tasks

  maxdiff "priorities" {
    prompt     = "Which of these matters most to you, and which matters least?"
    set        = claimTask.item
    items      = claims.choices
    mostLabel  = "Most important"
    leastLabel = "Least important"
  }
}
```

`from` is required: the list to pick from. It is any list expression a
question's `choices` accepts, such as a choice list's choices
(`products.choices`), a question's `selected` or a `concat`, or a design
table's [`versions`](table.md#research-designs). An expression that is not a
list is an error.

`count` is optional: how many items to pick, a whole number of at least 1. It
is 1 when left out. The output is a list whatever the count, so
`claimSet.value[0]` is the version a respondent was given.

`method` is optional: `"leastFill"`, the default, or `"random"`.

- **Least fill** without targets gives the item with the lowest count. With a `count` above 1,
  it gives the `count` items with the lowest counts; where items tie for a
  place, the ones given are chosen at random among them. An item's count rises
  the moment a respondent is given it, whether or not they go on to complete.
- **Random** is a plain random draw of `count` items without replacement. It
  keeps no counts.

### Per-target sample sizes

A least-fill pick may declare named `target` blocks. For example, the keys
below are the actual version IDs in the attached design file:

```hcl fragment
pick "booklet" {
  from = phoneDesign.versions
  target "standard" {
    values = [1]
    n = 50
  }
  target "boost" {
    values = [2]
    n = 150
  }
}
```

Each target has a unique name, a nonempty list of distinct literal keys and a
positive whole-number `n`. For choices the key is the choice value, for design
versions it is the version ID and for scalar lists it is the item itself.
Compare keys by type and value. Every possible candidate needs a target.
Check attached versions before fielding; for a dynamic list check the keys
before committing any part of a pick. Targets apply only to least fill.

For each place in the pick, consider groups containing an eligible remaining
item. Within the current `balanceOn` combination, choose the group with the
lowest ratio of assignments credited to it divided by its N. Compare exact
fractions: 30/150 wins over 20/50. Then choose its least-assigned remaining
item, counting that item's assignments across groups in the same combination.
Break ties at either stage uniformly at random. Credit only the winning group
and item, remove that item from every group for this draw, and repeat until
`count` or exhaustion. An N sets a proportion: assignment continues beyond
100%. Keep each item's credited group with the assignment so replay and
screen-out apply exactly once. The output lists the original items in draw order.

### Balancing categories

`balanceOn` is optional, and only for least fill: a list of expressions,
written `balanceOn = [ageBracket.value, gender.value]`. Least fill then keeps
one tally per combination of their values, so a respondent gets the
lowest-count items among respondents with the same values. Each entry is a
category:

- a single-choice answer's value, such as a `radio`'s `value`;
- the value of a coded `var` or `param`, one that labels its values with
  `choices` and holds one value;
- a yes/no expression, such as `contains(brands.value, 3)` or
  `age.value >= 35`.

A raw number, free text or a list on its own, such as a `checkbox`'s value, is
an error: band a number with a coded `var` or a comparison, and test a list
for one choice with `contains`. Each entry reads only what is asked or worked
out before the `pick`, because the pick is made when the respondent reaches
it; reading an element written after it is an error. A `param`, a
`choiceList` or a `table` may be read wherever it is written, and inside a
`forEach` so may the current pass of the loop. `balanceOn` with
`method = "random"` is an error.

`when` is optional: who gets a pick. A respondent for whom it is false gets an
empty list.

Like every element, it accepts [`annotations`](../language.md#annotations).
It has no human-readable fields: the wording of the items is where the list is
written.

## Rules for whoever fields the survey

These rules bind any host that runs the survey. The verifier checks only the
survey's own text and never reads a design file, so they are not verifier
findings.

- **Least fill is the default.** Unless `method = "random"`, items are given
  by least fill.
- **Counts rise at assignment.** An item's count rises by one the moment the
  pick gives it to a respondent, not when they complete. A respondent who
  later drops out stays counted, so the counts include respondents still in
  progress and those who abandon the survey. A respondent who is screened out
  is no longer counted: the screen-out releases the item. Because each pick
  counts at once, respondents in progress at the same time see the counts the
  others' picks have already raised.
- **Ties are broken at random.** Where items share the lowest count, or tie
  for the last of `count` places, the ones given are drawn at random among
  them.
- **One tally per combination.** With `balanceOn`, the counts are kept per
  combination of the entries' values, worked out when the respondent reaches
  the `pick`. A respondent's items are the lowest-count ones among respondents
  with the same combination; an unanswered entry counts as a value of its own.
- **Random keeps no counts.** A random draw gives `count` different items,
  each set of items equally likely.
- **A short list gives what it has.** When `from` holds fewer items than
  `count`, the respondent is given all of them, in the order least fill or the
  draw puts them.
- **The pick is made once.** A respondent keeps the items they were given for
  the whole of their session, and is counted once; going back does not pick
  or count again.
- **Order.** With targets the output follows the draw above. Otherwise the output lists the items from the lowest count up, ties in
  their drawn order; for a random draw, in drawn order. Show them in another
  order with `shuffle` or a question's `order`.
- **The design's values are the question's values.** Every value in a design
  must be a value the question that shows it declares; see the
  [table](table.md#research-designs). Whoever attaches, generates or compiles
  the design checks this.

## Outputs

| Output  | What it is                                                                                                                                           |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `value` | The items picked for this respondent, always a list: one item when `count` is 1. `[]` when `when` is false. Each item is exactly as `from` holds it. |

An item picked from choices is the choice record, as a `selected` item is:
`productPool.value[0].label`, `[for p in productPool.value : p.value]`. An
item picked from a design's `versions` is a version record:

| Member    | What it is                                                                                                                  |
| --------- | --------------------------------------------------------------------------------------------------------------------------- |
| `version` | The version, from the design's `version` column.                                                                            |
| `tasks`   | The version's rows grouped by task, in task order: one list per task, each holding that task's rows, in the design's order. |

A row is a record of column to cell. When the table declares `columns`, a
row's fields and their types are known and a read of an undeclared column is
an error; otherwise any column may be read. A `forEach` over
`claimSet.value[0].tasks` shows one screen per task, as above.

## Reference

- [Fields, outputs and mapping](../fields.md#pick), the
  [normalized schema](../schemas/pick.json) and the
  [output schema](../outputs/pick.json).
- [research.osl](../../examples/research.osl).
