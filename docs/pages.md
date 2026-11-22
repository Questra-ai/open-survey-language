# Declared pages and native references

A page is a named, top-level declaration. It exists to put several elements on
one page: an element joins it with a native HCL identity access
(`page = preferences.id`); bare names, quoted strings and computed references
are rejected. An element that names no page is a page of its own, so a question
alone on its page needs no declaration.

```hcl
display "welcome" {
  content = "Thank you for taking part."
}

page "preferences" {}

radio "preference" {
  page = preferences.id
  prompt = "Which option do you prefer?"
  choices = [
    { value = "a", label = "First option" },
    { value = "b", label = "Second option" }
  ]
}

text "reason" {
  page = preferences.id
  prompt = "Why do you prefer it?"
}
```

This survey has two pages: `welcome`, then `preferences` with both questions.

`page = preferences.id` creates a membership edge. It resolves only against
top-level declarations, irrespective of local loop bindings, and must have
exactly one target of kind `page`. Missing, duplicate, ambiguous and wrong-kind
relationships produce errors. Declarations may follow their references. Pages
cannot be declared inside groups or loops; nested resources may reference
top-level pages. Page declarations expose `id` and are not skip destinations.

## Order

A survey's order is the document's order of page positions. There is no
ordering attribute.

1. **A declared page sits where its `page` block is written.** Moving the block
   moves the page.
2. **A presented element that names no page is a page of its own**, where the
   element is written. Presented elements are the questions (`text`, `number`,
   `date`, `time`, `textList`, `numberList`, `radio`,
   `checkbox`, `rank`, `matrix`, `maxdiff`, `conjoint`,
   `recording`, `textHighlight`), `display` and `group`. A `forEach` is a
   position too, where it is written; its iterations are paged as described
   under [groups and loops](#groups-and-loops).
3. **The elements of a declared page are ordered among themselves by where they
   are written.** Where they are written relative to other pages' content does
   not matter: they are still part of their page. Writing them right after the
   declaration is the convention, not a requirement.

A declared page with no element on it shows nothing.

### Routing, data and declarations

`skip`, `terminate` and `quota` take effect where they are written: after the
page positions before them and before the positions after them. Their `page`
attribute, when present, does not move them. A `skip` to an element on a
declared page goes to that page, at the page's position; the target is still the
element, never the page. Data elements (`param`, `var`, `sample`,
`cross`) and declarations (`outcome`,
`choiceList`, `table`, `metadata`) are not pages, and their place in the
document does not change the order.

The verifier judges reachability at positions. An element on a declared page is
unreachable when its page is declared after an unconditional `terminate` or
inside the span an unconditional `skip` skips, wherever the element is written;
a `skip` whose target is on a page declared before the `skip` is not judged.

### Groups and loops

A `group` is one element. A group that names no page sits where it is written,
and each of its children is a page of its own, one after another in the group's
order. A group that names a page is shown on that page, with all its children.

A `forEach` sits where it is written; each iteration shows its body in order,
each child a page of its own. Iterations cannot share one page, so a loop is
never on a page.

Pages can only be declared at the top level, so a page cannot sit inside a body.
Inside a group that names no page, or a loop body, children that name the same
declared page share one page, which sits where the first of them is written in
that body. Page membership is still explicit and never inherited: a group's page
is not its children's membership.

### Randomization

`randomize` on a group shuffles its children, and with them their pages. On a
group that names a page it shuffles the children within that page. The elements
of a declared page keep their written order: there is no page-level shuffle. To
shuffle questions that share a page, put them in a group that names the page,
with `randomize`. Choice randomization is unaffected.

### Graph

`resourceReferenceGraph(program)` exports nodes with normalized program paths,
typed membership edges, findings and a `pageOrder` of node paths: the top-level
positions in document order: each `page` declaration, each top-level presented
element that names no page, and each top-level `forEach`. Invalid relationships yield no `pageOrder`. The
graph is static language information, not a respondent scheduler or runtime
implementation.

Groups' and loops' internal paging is described above; `pageOrder` lists only
top-level positions.

## Normalized representation

The parser preserves a reference as typed IR:

```json
{
  "kind": "resourceReference",
  "targetKind": "page",
  "name": "preferences"
}
```

Schema-linked reference metadata identifies relationship fields. Graph checking
and serialization operate on those declared sites, not on arbitrary equal strings
or arbitrary objects resembling this shape. Serialization emits canonical native HCL identity access (`preferences.id`).
The normalized reference name stays `preferences`, not `preferences.id`.
The shared language service supplies target-filtered completion, relationship
hover, definition and references in both Monaco and VS Code. A choice label or
prompt equal to a page name is not a page reference.
