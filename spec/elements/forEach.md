# `forEach` — Repeat elements over data

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Repeats its body once per item of a list: one pass per item.

## Inputs

`over` is the list. Nested blocks supply the body. Shuffling and filtering are written in `over`, not as loop settings: `over = shuffle(Q1.selected)` shuffles (stably per respondent), `over = [for c in Q1.selected : c if c.value != 99]` filters, and a list that is `null` or empty skips the loop. Over an [`assign`](assign.md)'s `tasks` the loop runs once per task of the respondent's version.

A loop sits in the survey's [order](page.md#order) where it is written. Each pass shows its body in order, each child a page of its own; nest a [`page`](page.md) in the body to put several questions on one screen. Passes never share a page, so a loop is never inside a page.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic.

## The loop's name

The loop's name is the handle; there is no separate name for the item. Everywhere, it is the list of passes. A pass has `item` (its item from `over`), `index` (its position, from 0) and the body's elements by name, each with all its members: `value`, `answered`, `presented`, `selected`, a grid's rows, a `custom` element's declared outputs, and so on. A nested loop is, in a pass, its own list of passes.

```hcl
forEach "brand" {
  over = shuffle(Q1.selected)

  page "brandPage" {
    radio "rating" {
      prompt  = "How would you rate ${brand.item.label}?"
      choices = [
        { value = 1, label = "Poor" },
        { value = 5, label = "Excellent" }
      ]
    }
    text "why" {
      prompt = "Why did you give ${brand.item.label} that rating?"
      when   = rating.value <= 2
    }
  }
}

var "lowCount" {
  expression = length([for pass in brand : pass if pass.rating.value <= 2])
}
```

- **Inside the body**, `brand.item` and `brand.index` with no index mean the current pass. Siblings are referenced by name (`rating.value`). Another pass is reached by index: `brand[brand.index - 1].item`.
- **Outside the body**, a loop is read by index (`brand[0].rating.value`) or with a `for` over the list. `brand.item` or `brand.index` with no index is an error there, and so is any other member of the loop itself (`brand.rating`). Body names do not escape: `rating` outside the loop is undeclared.
- **Names in the body** are unique across the file, like every other name. Nesting in a `page` or `group` inside the body does not change them.

## Indexes

Bad index access is an error, not a null. An index is a whole number, `brand.index`, or `brand.index` plus or minus a whole number; anything else is an error.

- **An index that can fall outside the list is an error unless it is guarded.** `brand[brand.index - 1]` on its own is rejected; `brand.index > 0 && brand[brand.index - 1].rating.value > 3` is accepted.
- **Reading a later pass's answers from inside the body is an error.** `brand[brand.index + 1].rating.value` can never have a value at that point. A later pass's `item` and `index` are fine once guarded: every item is known once the loop starts. Inside the body, a whole-number index `brand[n]` reads answers only when guarded by `brand.index > n`.
- **A whole-number index into a list of known length is checked outright.** With a literal three-item `over` (or a `choiceList`'s or a literal question's choices, or `shuffle` of one), `brand[5]` is an error and `brand[1]` is not. Into a list whose length is not known, `brand[1]` needs a guard such as `length(brand) > 1`.

The verifier recognises these guards, each a comparison with a whole number: `length(L) > n` or `>= n` (at least that many passes), `L.index > n` or `>= n` (the current pass is that far in), and `L.index + k < length(L)` or `L.index < length(L) - k` (at least `k` passes follow). Each may be written the other way round (`0 < L.index`). A guard counts when it is a conjunct to the left of the read in an `&&` chain, the test of a `? :` whose first branch holds the read, or a top-level conjunct of the element's own `when`.

## Outputs and dependencies

A loop exposes its passes and each pass's elements, and nothing else: `item` and `index` as members of the loop's own name only inside its body. In the data each pass is identified by its index and records its item, so analysis can regroup by what the pass was about.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#foreach).
- [Complete normalized input schema](../schemas/forEach.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/research.osl).
