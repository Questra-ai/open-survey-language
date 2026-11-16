# Declared pages and native references

A page is a named, top-level declaration. It exists to put several elements on
one page: an element joins it with a native HCL identity access
(`page = preferences.id`); bare names, quoted strings and computed references
are rejected. An element that names no page is a page of its own, so a question
alone on its page needs no declaration.

```hcl
present "welcome" {
  content = "<p>Thank you for taking part.</p>"
}

page "preferences" {}

oneOf "preference" {
  page = preferences.id
  prompt = "Which option do you prefer?"
  choices = [
    { value = "a", label = "First option" },
    { value = "b", label = "Second option" }
  ]
}

scalar "reason" {
  page = preferences.id
  scalar = "text"
  prompt = "Why do you prefer it?"
}
```

This survey has two pages: `welcome`, then `preferences` with both questions.

`page = preferences.id` creates a membership edge. It resolves only against
top-level declarations, irrespective of local loop bindings, and must have
exactly one target of kind `page`. Missing, duplicate, ambiguous and wrong-kind
relationships produce errors. Declarations may follow their references. Pages
cannot be declared inside groups or loops; nested resources may reference
top-level pages. Page declarations expose `id` and `telemetry.elapsedSeconds`
and are not goto destinations.

## Order

A survey's order is the document's order of page positions. There is no
ordering attribute.

1. **A declared page sits where its `page` block is written.** Moving the block
   moves the page.
2. **A presented element that names no page is a page of its own**, where the
   element is written. Presented elements are the questions (`scalar`, `oneOf`,
   `manyOf`, `orderOf`, `matrix`, `cardSort`, `maxdiffPick`, `conjointPick`,
   `videoResponse`, `textHighlight`), `present` and `group`. A `forEach` is a
   position too, where it is written; its iterations are paged as described
   under [groups and loops](#groups-and-loops).
3. **The elements of a declared page are ordered among themselves by where they
   are written.** Where they are written relative to other pages' content does
   not matter: they are still part of their page. Writing them right after the
   declaration is the convention, not a requirement.

A declared page with no element on it shows nothing.

`after` is not a page attribute. HCL compilation reports it at the attribute
with this message, and a normalized page that still carries `after` fails schema
validation with the same message:

> `after` is not a page attribute; pages are ordered by where they are declared —
> remove `after` and move this page declaration to where the page belongs in the
> survey

### Routing, data and declarations

`goto`, `terminate` and `quota` take effect where they are written: after the
page positions before them and before the positions after them. Their `page`
attribute, when present, does not move them. A `goto` to an element on a
declared page goes to that page, at the page's position; the target is still the
element, never the page. Data elements (`receive`, `compute`, `sample`,
`cross`) and declarations (assets, `function`, `terminationReason`,
`choiceList`, `table`, `metadata`) are not pages, and their place in the
document does not change the order.

The verifier judges reachability at positions. An element on a declared page is
unreachable when its page is declared after an unconditional `terminate` or
inside the span an unconditional `goto` skips, wherever the element is written;
a `goto` whose target is on a page declared before the `goto` is not judged.

### Groups and loops

A `group` is one element. Its `separator` decides how its children are paged:

- `merge`, the default, shows all its children together on one page. A merged
  group that names no page is a page of its own where it is written; one that
  names a page is shown on that page.
- `segment` gives each child a page of its own, in the group's order. A
  segmented group that names no page sits where it is written, its children's
  pages one after another. A group that names a page is one page, so a
  segmented group that names a page is shown on that page like a merged one.

A `forEach` sits where it is written; each iteration shows its body in order,
each child a page of its own. Iterations cannot share one page, so a loop is
never on a page: its `page`, if it has one, does not move it.

Pages can only be declared at the top level, so a page cannot sit inside a body.
Inside a segmented group or a loop body, children that name the same declared
page share one page, which sits where the first of them is written in that body;
inside a merged group, every child is on the group's page. Page membership is
still explicit and never inherited: a group or loop's page is not its children's
membership.

### Randomization

`randomize` on a segmented group shuffles its children, and with them their
pages. On a merged group it shuffles the children within the group's page. The
elements of a declared page keep their written order: there is no page-level
shuffle. To shuffle questions that share a page, put them in a merged group
with `randomize`. Choice randomization is unaffected.

### Graph

`resourceReferenceGraph(program)` exports nodes with normalized program paths,
typed membership edges, findings and a `pageOrder` of node paths: the top-level
positions in document order: each `page` declaration, each top-level presented
element that names no page, and each top-level `forEach`. Invalid relationships yield no `pageOrder`. The
graph is static language information, not a respondent scheduler or runtime
implementation.

Groups' and loops' internal paging is described above; `pageOrder` lists only
top-level positions. Existing group nesting, separator and loop iteration
semantics are otherwise unchanged. Group `separator` is retained because it
controls child presentation, unlike the removed unvalidated grouping strings.

`minDwellSeconds` is removed from pages and all shared resource fields. Use
existing expressions over page telemetry where the intended behavior calls for
them; no automatic wait, dwell enforcement or page-level disabled gate is added.
Meaningful choice/reason labels remain supported. A definition carries no questionnaire source mapping; see [unsupported attributes](unsupported-attributes.md).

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

## Pre-release migration

Before:

```hcl
oneOf "preference" {
  section = "main"
  page = "preferences"
  slot = "main"
  label = "Reviewer name"
  prompt = "Choose."
  choices = [{ value = 1, label = "First option" }]
}
```

After: declare `page "preferences" {}` and retain only `page = preferences.id` as
placement. Remove resource-level `section`, `slot` and reviewer `label`; the HCL
compiler rejects them with a migration message. `section` had no separate declared
entity or checked dependency and duplicated grouping metadata. Preserve prompt,
instructions, visibility, meaningful labels in
choices, noAnswer, research items and termination reasons. HCL block labels (the
resource names) also remain. Repeated-answer/loop slots are unrelated and unchanged.

There is no automatic string-to-page migration: converting arbitrary old names
could create invalid identifiers or merge distinct intended pages. Authors choose
explicit identifiers and update references. Normalized page strings now fail
schema validation. Removed extra keys follow each existing resource schema's
unknown-key policy (many strip extras); consumers should run source diagnostics
and migrate saved normalized data explicitly rather than rely on silent stripping.
Native termination references are a separate, deferred migration.

## Server-inferred page timing

Every declared page implicitly exposes `pageName.telemetry.elapsedSeconds` as
`number | null`, in seconds (fractional values allowed). The output snapshot is
`{ id: "intro", telemetry: { elapsedSeconds: null } }` for intro before a visit
is instantiated; zero
means a known zero duration. Telemetry is an output, never an authored page field.
Unknown page names and unavailable members are errors, not null outputs.

A visit starts when the server sends the current page render packet. Its elapsed
value grows from that send timestamp until the server accepts a response that
advances the page; that response's server receipt timestamp finalizes the duration.
Use the receipt timestamp of the accepted response, not the later validation or
processing completion time. Rejected validation, transport retries, duplicate sends
and resume within the same visit preserve the original start. An actual revisit
creates a new visit identity and start; the page output then represents that visit.
An older finalized visit may be retained in host history, but is not aggregated
into the current page output. Repeated finalization is idempotent: the first
accepted advancing response wins, including a zero duration.

This measures page turnaround, including network delay and time away. It is not
proof of reading, visibility, attention or active engagement. There is no client
telemetry reporting obligation, client timestamp, typing/focus/media metric or
separate question clock. Resources on a page reference that page's clock:

```hcl
page "intro" {}
scalar "reflection" {
  page = intro.id
  scalar = "text"
  prompt = "What stood out?"
  when = intro.telemetry.elapsedSeconds != null && intro.telemetry.elapsedSeconds >= 5
}
```

Existing `when`, `terminate` and `goto` expression sites can use this output.
This adds no automatic reevaluation schedule, gating field or enforcement policy;
The removed `minDwellSeconds` field has no replacement metadata field. The host
decides when to reevaluate expressions and send updated render packets.

### Host integration and reference helpers

The exported `PageOutputSchema` and `PageOutput` derive from the page-owned output
contract used by inference, validation, editor features and generated output schema.
`startPageVisit`, `pageTimingOutput` and `finalizePageVisit` are pure reference
helpers taking trusted server timestamps in milliseconds.
`pageTimingOutput(page, visit, nowMs)` now takes the resolved page declaration as
its first argument and includes `id: page.name` in the output. Hosts must pass the
correct declared page and its visit; this helper does not resolve declarations.
They do not read an
ambient clock, receive client reports, resolve resources, validate survey answers,
advance a page or persist state. Retry/error/resume means reusing the same state;
calling `startPageVisit` with the same identity and prior state also preserves it.
Only an actual revisit uses a fresh, host-unique identity. Hosts must route responses
to their original visit and prevent stale responses from finalizing a newer visit.
Concurrent acceptance requires atomic compare-and-set/persistence by the host;
separate immutable copies alone cannot provide cross-request idempotency.

Use one trusted, nondecreasing server time domain for send, response receipt and
active reads. Prefer monotonic elapsed timing within a process. Across restarts,
resume or distributed servers, persist and reconcile a comparable server timeline;
process-local monotonic timestamps cannot be compared across processes. Wall-clock
adjustments must be handled by the host without resetting the start or producing
negative time. Helpers reject nonfinite times, negative intervals and overflow;
finalized reads and repeated finalization keep the first stored endpoint regardless
of later finite time arguments. Hosts should persist timestamp units, visit identity,
start and final endpoint together. No timestamp is accepted from the respondent.

Deterministic library tests cover these snapshot and lifecycle rules. This language
repository contains no production respondent-server integration; its tests do not
claim that a host sends packets, persists visits or enforces dwell requirements.
This is an additive pre-release OSL output contract. OSP is unchanged.

## Explicit identity migration

`pageName` is the resource namespace. `pageName.id` is its stable declared identity,
equal to the page declaration's name. It exists before a visit and does not change
on retry, resume or revisit. It is not the per-visit identity used by timing helpers.
Renaming a declaration changes its identity and requires updating references.
In ordinary expressions `.id` has type `string`; in relationship fields the compiler
requires native page identity syntax and resolves the target kind, rather than
accepting any expression that happens to produce an equal string.

Migrate every authored page membership from `page = intro` to `page = intro.id`.
This includes nested resources and all existing shared page-reference sites.
The bare namespace, `"intro"`, `"intro.id"`, `"${intro.id}"`, `intro["id"]`,
other members and conditional/computed references are not relationship substitutes.
Unknown, wrong-kind and ambiguous declarations still fail.
Already-normalized typed reference objects keep their existing shape and meaning;
there is no migration of termination codes or choice-group strings in this change.

Remove every authored `minDwellSeconds`; HCL compilation reports a migration error
at that attribute and editor completion no longer offers it. The property is absent
from resource types and generated schemas. Legacy normalized data should be explicitly
migrated too: existing resource unknown-key policies are retained, so some schemas
strip extras while strict page schemas reject them.

For a question whose editing should depend on page turnaround, an explicit existing
input expression can express that choice:

```hcl
page "intro" {}
scalar "reflection" {
  page = intro.id
  scalar = "text"
  prompt = "What stood out?"
  disabled = intro.telemetry.elapsedSeconds != null && intro.telemetry.elapsedSeconds < 5
}
```

This controls input editability, not a page advancement barrier. `when` still controls
visibility; terminate/goto predicates still control their existing directives. No
expression is an automatic timer: hosts decide reevaluation and enforce the resolved
input rules. Duration still includes network delay and time away, and proves neither
visibility nor reading. Page output snapshots now require `id`; consumers of the
pure timing helper must supply the declaration argument noted above.

## Order migration

Earlier drafts ordered pages with `after = other.id` and left elements without a
page to the consumer. `after` is now an error, and page order is the document's
order. To migrate a definition:

1. Remove every `after` attribute.
2. Move each `page` block to where the page belongs in the survey. Following the
   old `after` chain gives the intended order: a page goes after the page its
   `after` named.
3. Remove `page` blocks that carry a single element, and that element's `page`
   attribute, unless something refers to the page's identity or telemetry: the
   element is then a page of its own where it is written.

A definition whose declarations were already written in their `after` order needs
only step 1. There is no automatic rewrite: when `after` disagreed with the
document's order, only the author knows whether the declaration or the
attribute was right.
