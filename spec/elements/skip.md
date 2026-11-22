# `skip` — Jump forward

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

A conditional jump forward to a later question or screen, written the way a questionnaire says "skip to Q9".

## Inputs

```hcl
skip "afterQ5" {
  when = Q5.value == 2
  to   = Q9
}
```

`to` is required and names the destination as a reference, without quotes. It must be a question or a [`display`](display.md) written after the skip; an unknown name, an earlier element, or an element of any other kind (a page, a terminate, a skip, a data or design element) is an error. `when` is the condition; without it the skip always jumps.

The elements a skip passes over are shown only when its `when` is false, and never when it has no `when`. Every tool derives their visibility this way. A skip into, out of or within a [`group`](group.md) whose order is randomized is an error, because "further on" has no fixed meaning there. A condition on each skipped element says the same thing; [prefer `when`](../authoring.md#logic) where that condition is simple.

A `skip` takes effect where it is written in the survey's [order](page.md#order). When its destination is on a declared page, it goes to that page, which sits where its `page` block is written.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic.

## Outputs and dependencies

None. Reachability checks report the elements a skip makes unreachable; the host performs the navigation.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#skip).
- [Complete normalized input schema](../schemas/skip.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
