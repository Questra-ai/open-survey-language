# Pages and survey order

A page is one screen. Its elements are nested blocks inside the `page` block and
are shown together, in the order they are written. An element written outside
any page is a page of its own, so a question alone on its screen needs no
`page` block.

```hcl
display "welcome" {
  content = "Thank you for taking part."
}

page "preferences" {
  minSeconds = 5

  radio "preference" {
    prompt = "Which option do you prefer?"
    choices = [
      { value = "a", label = "First option" },
      { value = "b", label = "Second option" }
    ]
  }

  text "reason" {
    prompt = "Why do you prefer ${preference.selected.label}?"
  }
}
```

This survey has two pages: `welcome`, then `preferences` with both questions.

Names stay flat. Nesting an element in a page never changes how it is
referenced: `reason` and every later element read `preference.value`, never
`preferences.preference`. Names are unique across the file. A page has no
outputs.

A page takes `minSeconds`, the least time in seconds a respondent stays on it (a
positive integer), and `when`, which skips the whole page when false. It may hold
questions, `display`, `var` and `group`; it never holds another page, at any
depth, nor routing (`skip`, `terminate`, `quota`), any other data or design
element, a declaration or a `forEach`. A page may sit at the top level, in a `group` or in a `forEach`
body.

## Order

A survey's order is document order. There is no ordering attribute.

1. **A page sits where its `page` block is written.** Moving the block moves the
   page and everything on it.
2. **A presented element written outside any page is a page of its own**, where
   it is written. Presented elements are the questions (`text`, `number`,
   `date`, `time`, `textList`, `numberList`, `radio`, `checkbox`, `rank`,
   `radioGrid`, `checkboxGrid`, `numberGrid`, `textGrid`, `maxdiff`, `conjoint`,
   `recording`, `textHighlight`, `custom`) and `display`.
3. **The elements of a page are shown in the order they are written in it.**

A page with no element in it shows nothing.

### Routing, data and declarations

`skip`, `terminate` and `quota` take effect where they are written: after the
positions before them and before the positions after them. A `skip` may name a
page and lands on it; a `skip` to an element nested in a page goes to that page
too, its target still being the element. Data elements (`param`, `var`, `assign`) and declarations (`outcome`,
`choiceList`, `table`, `metadata`) are not pages, and their place in the
document does not change the order.

The verifier judges reachability at positions. A page written after an
unconditional `terminate`, or inside the span an unconditional `skip` skips, is
unreachable with everything on it. A page whose `when` is the constant `false`
can never display.

### Groups and loops

A `group` orders and conditions its children; it never decides screens. Outside
a page, each of its children is a position of its own, one after another in the
group's order: a question or `display` is a page of its own, and a nested page
is that page. Inside a page, a group's children are all on that page.

A `forEach` sits where it is written. Each pass shows its body in order, each
child a position of its own, so a body that should share one screen nests a
`page`. Passes never share a page, so a loop is never inside a page.

### Randomization

`randomize` on a group shuffles its children. Outside a page that shuffles their
positions: "rotate sections A, B and C" is a group of pages. Inside a page it
shuffles the children within that screen: "shuffle Q5 to Q7 on one screen" is a
page holding a group. The elements of a page keep their written order unless a
group shuffles them. Choice randomization is unaffected.

## Normalized representation

A page is a resource with its elements in `body`, like `group` and `forEach`:

```json
{
  "kind": "page",
  "name": "preferences",
  "minSeconds": 5,
  "body": [{ "kind": "radio", "name": "preference" }]
}
```

Serialization writes the elements back as nested blocks. The shared language
service lists nested elements under their page in document symbols and offers a
page's own fields (`minSeconds`, `when`, `annotations`) inside its block.
