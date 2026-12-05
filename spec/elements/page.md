# `page` — One screen

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Shows several elements together, on one screen.

## Fields

A page nests its elements as blocks inside it; they are shown in the order
they are written. Nesting never changes how an element is referenced: names
stay flat, so an element in a page is read by its own name from anywhere
(`age.value`, never `about.age`). An element written outside any page is a
page of its own, so a question alone on its screen needs no `page` block.

```hcl
# Page 1: alone on its page, so no page block.
display "welcome" {
  content = "Thank you for taking part."
}

# Page 2: two questions on one page.
page "about" {
  minSeconds = 5

  number "age" {
    prompt  = "How old are you?"
    integer = true
  }

  text "city" {
    prompt = "Which city do you live in?"
  }
}

# Page 3.
text "comments" {
  prompt = "Anything else to add about ${city.value}?"
}
```

`minSeconds` is the least time, in seconds, a respondent stays on the page: a
positive integer. `allowBack` (`true` or `false`) overrides enclosing `group`
and `metadata` [back-navigation](../language.md#back-navigation) for this
screen. `when` skips the whole page when it is false.

A page holds questions, [`display`](display.md), [`var`](var.md) and
[`group`](group.md) (to shuffle elements within the screen; a group inside a
page cannot set `allowBack`). It never holds
another page, at any depth, nor a `forEach`, routing, or another data, design
or declaration element: each is an error. A page may sit at the top level, in
a `group` or in a `forEach` body. A page with no element in it shows nothing.

The page sits in the survey's [order](../language.md#pages-groups-and-survey-order)
where its block is written. A `skip` may name a page and lands on it; a `skip`
to an element in a page goes to that page.

Like every element, it accepts [`annotations`](../language.md#annotations).
A page has no human-readable fields of its own.

## Outputs

| Output           | What it is                                                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `elapsedSeconds` | Seconds spent on this page from render to submission across visits; null when the page was not presented or is not submitted. |

Its elements keep their own outputs.

The name `minSeconds` is one of the specification's
[open items](../README.md#open-items).

## Reference

- [Fields and mapping](../fields.md#page) and the
  [normalized schema](../schemas/page.json).
- [pages.osl](../../examples/pages.osl).
