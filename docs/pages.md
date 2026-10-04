# Declared pages and native references

A page is a named, top-level declaration. Assign a resource with a native HCL
reference; quoted names and computed references are rejected.

```hcl
page "Intro" {}
page "Preferences" {
  after = Intro
}

oneOf "Preference" {
  page = Preferences
  prompt = "Which option do you prefer?"
  choices = [
    { value = "a", label = "First option" },
    { value = "b", label = "Second option" }
  ]
}
```

Declarations may follow their references. `page = Preferences` creates a
membership edge; `after = Intro` creates an ordering prerequisite between pages.
Both resolve only against top-level declarations, irrespective of local loop
bindings. A reference must have exactly one target of kind `page`. Missing,
duplicate, wrong-kind and self/cyclic ordering relationships produce errors.
Pages cannot be declared inside groups or loops. Nested resources may reference
top-level pages. Page declarations expose no expression outputs and are not goto
destinations; existing goto question/screen rules remain unchanged.

`resourceReferenceGraph(program)` exports nodes with normalized program paths,
typed membership/order edges, findings and a stable `pageOrder` of node paths.
`after` prerequisites come first, with declaration order breaking ties between
available pages. Invalid relationships yield no `pageOrder`. Membership does not
create an execution-order edge. The graph is static language information, not a
respondent scheduler or runtime implementation.

Page membership is optional and explicit on each resource that supports `page`.
An unassigned resource remains unassigned; a group or loop page does not silently
assign its children. Existing group nesting, randomization, separator and loop
iteration semantics are independent. Consumers must decide presentation behavior
for mixed assigned/unassigned resources; this change does not infer it from source
order or duplicate page names. Group `separator` is retained because it controls
child presentation, unlike the removed unvalidated grouping strings.

Pages accept optional nonnegative integer `minDwellSeconds`. These are declarative metadata; enforcement, including how page
and resource dwell requirements interact, remains a consumer responsibility.
Meaningful choice/reason labels remain supported. Authored questionnaire provenance is removed; see [migration](source-mapping-removal.md).

## Normalized representation

The parser preserves a reference as typed IR:

```json
{
  "kind": "resourceReference",
  "targetKind": "page",
  "name": "Preferences"
}
```

Schema-linked reference metadata identifies relationship fields. Graph checking
and serialization operate on those declared sites, not on arbitrary equal strings
or arbitrary objects resembling this shape. Serialization emits native HCL names.
The shared language service supplies target-filtered completion, relationship
hover, definition and references in both Monaco and VS Code. A choice label or
prompt equal to a page name is not a page reference.

## Pre-release migration

Before:

```hcl
oneOf "Preference" {
  section = "main"
  page = "preferences"
  slot = "main"
  label = "Reviewer name"
  prompt = "Choose."
  choices = [{ value = 1, label = "First option" }]
}
```

After: declare `page "Preferences" {}` and retain only `page = Preferences` as
placement. Remove resource-level `section`, `slot` and reviewer `label`; the HCL
compiler rejects them with a migration message. `section` had no separate declared
entity or checked dependency and duplicated grouping metadata. Preserve prompt,
instructions, visibility, dwell settings, meaningful labels in
choices, noAnswer, research items and termination reasons. HCL block labels (the
resource names) also remain. Repeated-answer/loop slots are unrelated and unchanged.

There is no automatic string-to-page migration: converting arbitrary old names
could create invalid identifiers or merge distinct intended pages. Authors choose
explicit identifiers and update references. Normalized page/after strings now fail
schema validation. Removed extra keys follow each existing resource schema's
unknown-key policy (many strip extras); consumers should run source diagnostics
and migrate saved normalized data explicitly rather than rely on silent stripping.
Native termination references are a separate, deferred migration.
