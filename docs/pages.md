# Declared pages and native references

A page is a named, top-level declaration. Assign a resource with a native HCL
identity access (`preferences.id`); bare names, quoted strings and computed
references are rejected.

```hcl
page "intro" {}
page "preferences" {
  after = intro.id
}

oneOf "preference" {
  page = preferences.id
  prompt = "Which option do you prefer?"
  choices = [
    { value = "a", label = "First option" },
    { value = "b", label = "Second option" }
  ]
}
```

Declarations may follow their references. `page = preferences.id` creates a
membership edge; `after = intro.id` creates an ordering prerequisite between pages.
Both resolve only against top-level declarations, irrespective of local loop
bindings. A reference must have exactly one target of kind `page`. Missing,
duplicate, wrong-kind and self/cyclic ordering relationships produce errors.
Pages cannot be declared inside groups or loops. Nested resources may reference
top-level pages. Page declarations expose `id` and `telemetry.elapsedSeconds` and are not goto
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
explicit identifiers and update references. Normalized page/after strings now fail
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

Migrate every authored page membership from `page = intro` to `page = intro.id`,
and every ordering prerequisite from `after = intro` to `after = intro.id`.
This includes nested resources and all existing shared page-reference sites.
The bare namespace, `"intro"`, `"intro.id"`, `"${intro.id}"`, `intro["id"]`,
other members and conditional/computed references are not relationship substitutes.
Unknown, wrong-kind and ambiguous declarations and cyclic ordering still fail.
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
