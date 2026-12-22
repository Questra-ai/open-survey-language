# `group` — Order and condition elements

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Orders and conditions a run of elements.

## Fields

Nested blocks are the group's children: questions, [`display`](display.md),
[`var`](var.md), [pages](page.md) and other groups. Names stay flat: a child
is read by its own name from anywhere, never through the group.

```hcl
radio "owner" {
  prompt  = "Do you own a bicycle?"
  choices = [{ value = true, label = "Yes" }, { value = false, label = "No" }]
}

group "cycling" {
  when      = owner.value == true
  randomize = true

  page "frequency" {
    number "rides" {
      prompt  = "How many rides did you take last week?"
      integer = true
      min     = 0
    }
  }

  page "routes" {
    text "favourite" {
      prompt = "What is your favourite route?"
    }
  }
}
```

`randomize = true` shuffles the children for each respondent; left out, they
keep their written order. Whether the shuffled order is kept when the
respondent goes back is up to the host; see
[random orders](../language.md#random-orders). `allowBack` (`true` or `false`) sets
[back-navigation](../language.md#back-navigation) for the screens in this
group, overriding outer groups and `metadata` while deferring to any nested
group or `page` that sets its own `allowBack`. `when`, when false, shows none
of the children: a page's `when` skips one screen, a group's can skip a run of
screens.

A group never decides screens. Outside a page, each child is a position of its
own in the survey's [order](../language.md#pages-groups-and-survey-order): a
question or `display` is a page of its own, and a nested page is that page, so
shuffling sections is a group of pages, as above. Inside a page, all the
children are on that page, so shuffling questions on one screen is a page
holding a group. A group inside a page cannot hold a page or set `allowBack`. A `skip` into, out
of or within a randomized group is an error.

Like every element, it accepts [`annotations`](../language.md#annotations).
A group has no human-readable fields.

## Outputs

| Output      | What it is                                                                       |
| ----------- | -------------------------------------------------------------------------------- |
| `presented` | Execution reached the group and its `when` held, so its children could be shown. |

Each child keeps its own outputs.

## Reference

- [Fields and mapping](../fields.md#group) and the
  [normalized schema](../schemas/group.json).
- [all-resources.osl](../../examples/all-resources.osl).
