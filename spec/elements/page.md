# `page` — Declare a page

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Names a page so elements can refer to its identity and shared timing.

## Inputs

A page declaration puts several elements on one page. An element joins it with `page = name.id`; the declaration has no ordering attribute. `tags` carries presentation preferences. Pages must be top-level declarations. Membership is explicit on each element, including nested ones, and is not inherited from groups or loops.

`after` is not a page attribute. Writing one is an error: "`after` is not a page attribute; pages are ordered by where they are declared — remove `after` and move this page declaration to where the page belongs in the survey".

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Order

A survey's order is the document's order of page positions:

1. A declared page sits where its `page` block is written.
2. A presented element (a question, `present` or `group`) that names no page is a page of its own, where the element is written. A question alone on its page needs no `page` block. A `forEach` sits where it is written and is never on a page.
3. The elements of a declared page are ordered among themselves by where they are written. Where they are written relative to other pages' content does not matter; writing them right after the declaration is the convention.

```hcl
# Page 1: alone on its page, so no page block.
present "welcome" {
  content = "<p>Thank you for taking part.</p>"
}

# Page 2: two questions on one page.
page "about" {}

scalar "age" {
  page   = about.id
  scalar = "number"
  prompt = "How old are you?"
}

scalar "city" {
  page   = about.id
  scalar = "text"
  prompt = "Which city do you live in?"
}

# Page 3.
scalar "comments" {
  scalar = "text"
  prompt = "Anything else to add?"
}
```

Routing (`goto`, `terminate`) and `quota` take effect where they are written, between the positions before and after them; naming a page does not move them. A `goto` to an element on a declared page goes to that page. Data elements and declarations are not pages. A declared page with no element on it shows nothing. The [order contract](../../docs/pages.md#order) covers groups, loops and randomization.

## Outputs and dependencies

`id` is the stable declared name. `telemetry.elapsedSeconds` is `number | null`: null before a visit, then server-inferred turnaround time until an accepted advancing response. It includes network delay and time away, and is not proof of attention.

## Contract details

See the full [page identity, membership, order and timing contract](../../docs/pages.md), including visit lifecycle and normalized references.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#page).
- [Complete normalized input schema](../schemas/page.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/declared-pages.osl).
