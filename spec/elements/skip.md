# `skip` — Jump forward

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

A conditional jump forward to a later question, screen or page, written the
way a questionnaire says "skip to Q9".

## Fields

```hcl
radio "Q5" {
  prompt  = "Do you own a car?"
  choices = [{ value = 1, label = "Yes" }, { value = 2, label = "No" }]
}

skip "afterQ5" {
  when = Q5.value == 2
  to   = Q9
}

text "Q6" {
  prompt = "What make is it?"
}

number "Q9" {
  prompt  = "How many people live in your home?"
  integer = true
  min     = 1
}
```

`to` is required and names the destination as a reference, without quotes. It
must be a question, a [`display`](display.md) or a [`page`](page.md) written
after the skip; an unknown name, an earlier element (including a page the skip
is written in), or an element of any other kind (a group, a loop, a terminate,
a skip, a data or design element) is an error. A skip to a page lands on that
page; a skip to an element nested in a page goes to that page. `when` is the
condition; without it the skip always jumps.

The elements a skip passes over are shown only when its `when` is false, and
never when it has no `when`. Every tool derives their visibility this way. A
skip into, out of or within a [`group`](group.md) whose order is randomized is
an error, because "further on" has no fixed meaning there; a skip to a page is
judged at the page's position, so a page in such a group is not a destination.

A `skip` takes effect where it is written in the survey's
[order](../language.md#pages-groups-and-survey-order).

Like every element, it accepts [`annotations`](../language.md#annotations).
It has no human-readable fields.

## Outputs

None. Reachability checks report the elements a skip makes unreachable; the
host performs the navigation.

## Reference

- [Fields and mapping](../fields.md#skip) and the
  [normalized schema](../schemas/skip.json).
- [all-resources.osl](../../examples/all-resources.osl).
