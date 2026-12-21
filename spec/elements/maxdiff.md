# `maxdiff` — Choose most and least

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

One screen of a MaxDiff: the respondent sees a set of items and picks the one
that matters most and the one that matters least.

## Fields

```hcl
choiceList "features" {
  choices = [
    { value = 1, label = "Long battery life" },
    { value = 2, label = "Light weight" },
    { value = 3, label = "Bright screen" },
    { value = 4, label = "Quiet keyboard" }
  ]
}

table "featureDesign" {
  from    = file("feature-design.csv")
  columns = { version = "number", task = "number", item = "number" }
}

pick "featureSet" {
  from = featureDesign.versions
}

forEach "featureTask" {
  over = featureSet.value[0].tasks

  maxdiff "priorities" {
    prompt     = "Which of these matters most to you in a laptop, and which matters least?"
    set        = featureTask.item
    items      = features.choices
    mostLabel  = "Most important"
    leastLabel = "Least important"
  }
}

var "topPicks" {
  expression = [for answer in featureTask : answer.priorities.most.value]
}
```

`set` is required: an expression for the rows of the current task, usually
the current item of a [`forEach`](forEach.md) (`featureTask.item`) over the
`tasks` of the version a [`pick`](pick.md) gave
(`over = featureSet.value[0].tasks`); the design's layout is on the
[`table`](table.md#research-designs) page. `items` is required: the list the design's
numbers refer to, each entry `{ value, label }` with unique values, written out
or produced by an expression such as `features.choices`. The design carries
the numbers and the survey carries the wording, so the wording is translated
here. `mostLabel` and `leastLabel` are required and name the two judgments.

The order of the items on each screen comes from the design, which is balanced
by position, so the element has nothing to order. A best-worst screen is
always answered by the respondent: it takes no `optional`, `default`,
`disabled` or `autoSet`. A follow-up, such as an anchoring question, is an
ordinary question after the `maxdiff` inside the loop, or a grid after the
loop.

It also accepts `instructions`, `validation`, `confirmation` and `messages`, whose only key is
`required`, and `when`. A field this page does not list is an unknown
attribute on this element.

Like every element, it accepts [`annotations`](../language.md#annotations).
Its human-readable fields are translated in a
[translation file](../language.md#translations): `prompt`, `instructions`,
`mostLabel`, `leastLabel`, `items.<value>.label` and `messages.required`. An
item written literally inside an `items` expression, such as the one in
`concat(features.choices, [{ value = 9, label = "Something else" }])`, is
translated by the same key; an item from a shared list is translated where the
list is written.

## Outputs

`prompt` returns the [last wording shown](../language.md#presented-wording), or null if never shown.

| Output           | What it is                                                                                                                          |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `most`           | The item picked as most, as `{ value, label }` from `items`; null when the screen was not answered.                                 |
| `least`          | The item picked as least, as `{ value, label }` from `items`; null when the screen was not answered.                                |
| `answered`       | An answer was submitted.                                                                                                            |
| `presented`      | The screen was shown.                                                                                                               |
| `elapsedSeconds` | Seconds spent on the screen showing this element from render to submission across visits; null when not presented or not submitted. |

There is no `value`: it would repeat `most` and `least`. Outside the loop,
read every screen's answer through the loop's passes, as `topPicks` does above.

## Reference

- [Fields, outputs and mapping](../fields.md#maxdiff), the
  [normalized schema](../schemas/maxdiff.json) and the
  [output schema](../outputs/maxdiff.json).
- [research.osl](../../examples/research.osl).
