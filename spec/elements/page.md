# `page` — One screen

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Shows several elements together, on one screen.

## Inputs

A page nests its elements as blocks inside it; they are shown in the order they are written. Nesting never changes how an element is referenced: names stay flat, so an element in a page is read by its own name from anywhere (`age.value`, never `about.age`). An element written outside any page is a page of its own, so a question alone on its screen needs no `page` block.

`minSeconds` is the least time, in seconds, a respondent stays on the page: a positive integer. `when` skips the whole page when it is false.

A page may hold questions, [`display`](display.md), [`var`](var.md) and [`group`](group.md) (to shuffle elements within the screen). It never holds another page, at any depth, nor a `forEach`, routing or any other data element: each is an error. A page may sit at the top level, in a `group` or in a `forEach` body.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic.

## Order

A survey's order is document order:

1. A page sits where its `page` block is written.
2. A presented element (a question or `display`) written outside any page is a page of its own, where it is written.
3. The elements of a page are shown in the order they are written in it.

```hcl
# Page 1: alone on its page, so no page block.
display "welcome" {
  content = "Thank you for taking part."
}

# Page 2: two questions on one page.
page "about" {
  minSeconds = 5

  number "age" {
    prompt = "How old are you?"
  }

  text "city" {
    prompt = "Which city do you live in?"
  }
}

# Page 3.
text "comments" {
  prompt = "Anything else to add, at ${age.value}?"
}
```

Routing (`skip`, `terminate`) and `quota` take effect where they are written, between the positions before and after them. A `skip` may name a page as its destination and lands on it; a `skip` to an element in a page goes to that page too. Data elements and declarations are not pages. A page with no element in it shows nothing. The [order contract](../../docs/pages.md#order) covers groups, loops and randomization.

## Outputs and dependencies

A page has no outputs. Its elements keep their own.

## Open items

The name `minSeconds` is still to be confirmed.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#page).
- [Complete normalized input schema](../schemas/page.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/declared-pages.osl).
- [Pages and survey order](../../docs/pages.md).
