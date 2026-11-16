# Shared language machinery

[Specification overview](README.md) · [Element reference](README.md#supported-element-types) · [Survey examples](examples.md)

This page defines the rules shared by OSL elements (called resources in the schema and tooling). Individual element pages define their inputs, outputs and additional constraints.

## Text and normalized representation

The sole document extension is `.osl`. The syntax is HCL2: resource blocks,
`key = value` attributes, quoted strings and heredocs, lists, object maps, numbers,
booleans, null, and `#`, `//` or block comments. Attributes obey HCL newline rules.
The pinned HCL parser supplies syntax diagnostics; the OSL mapping then constructs
an ordered program array. HCL acceptance alone does not imply OSL validity.

`metadata { ... }` is anonymous. Other resource declarations have one quoted name,
for example `scalar "age" { ... }`. Names MUST start with an ASCII letter,
contain only letters/digits/underscores, and be at most 64 characters. Examples use
lower camel case resource identifiers. Resource names and choice values are
stable identities; display labels are not identities.
The verifier checks duplicate names in composition scopes. Each normalized resource
has a `kind` discriminator; named resources also have `name`. The serializer emits
canonical HCL rather than preserving comments or original formatting.

Each resource's `fromHcl` mapping specifies its surface syntax. Notably, `choice`,
`attribute`, `holdout`, `bucket`, `param` and function statement blocks are nested
syntax, not extra top-level resource kinds. `group` and `forEach` contain resource
bodies. Normalized `kind`, `name` and `body` fields are supplied by block structure,
not authored as ordinary attributes (metadata has its own authored `name`).
See [all-resources.osl](../examples/all-resources.osl) for every resource kind and
[cross.osl](../examples/cross.osl) for a complete generated cross design consumer.

## Resources, types and answers

Scalar data types include text, paragraph, number, integer, boolean and date. Selection resources
retain typed choice values and labels. Multi-selection and ranking produce arrays;
matrices use their declared answer modes. Card sorting, conjoint and MaxDiff use
their own schema-defined shapes, rather than being aliases of single selection.
Text highlights map token keys to markers; video responses bind consumer-specific
recording handles.
Input configuration, validation constraints, exclusive/other-specify choices,
selection order, randomization, resource tags and annotations are defined in the nested schemas.
These authoring contracts do not require this repository to implement respondent UI.

Choice sources support literal choices, named lists, prior selections, filtering,
alignment and runtime expressions. Carry-forward checks resolve compatible bindings;
choice values must satisfy their source and answer schemas. Ordering and randomization
must retain pinned/excluded/grouped choice semantics in the shared expansion utilities.
`compute` binds typed derived values; `receive` declares externally supplied values.
Assets are named typed references; media checks validate existence, kind and MIME.
Tables declare typed tabular data. Content is HTML-bearing text with `${...}` piping;
pipe references and tag balance are checked. Validation is not an HTML sanitizer.

## Expressions and references

Runtime-expression attributes are parsed to the shared Acorn-based expression AST;
HCL interpolation wrappers are normalized by the mapping. Supported constructs include
literals, resource references and members, arithmetic/comparison/logical operators,
conditional expressions, arrays/objects, indexing, registered function/method calls,
arrow expressions, HCL splats and list/object comprehensions. These are language
expressions, not permission to execute arbitrary JavaScript statements or globals.
The AST parser and verifier reject unsupported syntax, unknown helpers and invalid
member use. [The complete registry](expressions.md) defines callable signatures,
member meaning and session fields. There is no invented `join` or `anyContains` helper.

`.value`, `.presented` and `.answered` have distinct capabilities determined by kind.
Selection members preserve scalar versus array shapes. Array property broadcasting
is not implicit: use comprehensions to extract fields. Scope checks also distinguish
lexical loop iterators from named loop resources. Outside a loop, its body bindings
are accessed through the loop name and represent per-iteration arrays; bare body
names do not escape. Nested loop arrays require explicit traversal.

Ordinary references follow resource scope and execution order. Hidden/data resources
have the dependency ordering and allowed forward references implemented in
`order-hidden-resources.ts` and verifier scope rules. Dependencies, unavailable values, incompatible access,
undefined references and type/arity mismatches are checked where statically decidable.
Custom callables and their statement/type rules are specified in [function](elements/function.md).

## Composition and control

`group` groups nested resources and ordering behavior. `forEach` iterates its declared
source with a lexical iterator and a resource body. Static source/choice/loop expansion
utilities are provided by the core. `goto` targets must resolve to allowed destinations;
forward target existence is distinct from a forward value reference. `when` conditions
control resource participation. Quota buckets define named predicates and absolute or
percentage targets; percentages require a study respondent goal. Termination references
use the `terminate.code` identifier string. HCL mapping defaults an omitted code to
`screenOut`. If the program declares any `terminationReason` resources, the verifier
requires the code to match one; it preserves the current permissive behavior when
no reason registry is declared. The normalized IR does not yet contain a native
reference node for this link. Reachability and termination checks report
statically detectable blocked or inconsistent paths.

Verification is conservative static analysis, not exhaustive execution of every survey
path, a quota service or proof that every expression evaluates successfully for all
respondents. Dynamic values, external assets, quota state and fielding assignments are
runtime responsibilities. Core confidence findings map to editor severities as described
in [diagnostics](diagnostics.md).

## Shared input behavior and presentation

On respondent inputs, `when` controls participation, `default` initializes an
unanswered draft once, and `disabled` controls editability. A default must match
the input's value type and does not itself submit an answer. Disabling an input
does not hide it, clear its value, mark it answered or bypass validation.
`autoSet` retains its separate conditional skip-and-bind behavior.

The full [input behavior contract](../docs/input-behavior.md) specifies validation,
initialization across retry/resume and host responsibilities. A `receive` default
has its own external-binding meaning. These fields are not interchangeable.

Opaque `tags` express presentation preferences on elements that support them.
Unknown tags are valid and cannot change normative values, validation or logic.
There is no universal widget registry. Configuration fields vary by element type;
a field accepted on one input is not automatically accepted on another.

## Annotations

Every element, including `page`, `group`, `forEach` and `metadata`, accepts an
optional `annotations` attribute: an opaque key-value bag that a front end can
use to render the same canonical element differently.

```hcl
group "sizing" {
  annotations = {
    "ui/component" = "mannequin"
    "ui/options"   = { zones = ["chest", "waist"] }
  }
}
```

Keys are non-empty strings, namespaced by convention as `namespace/name` (for
example `ui/component`). The convention is recommended, not required: a key that
does not follow it remains valid and preserved, and the verifier reports it as a
`medium` finding. Values are JSON-compatible literals: string, number, boolean,
null, list or object.

Annotations MUST NOT change values, validation, logic or the data contract. They
are not expressions and are not interpolated: no output member exposes them, a
bare expression or a string containing an HCL template sequence (`${...}`,
`%{...}`) is rejected, and the escapes `$${` and `%%{` produce a literal `${` and
`%{`. Unknown annotations are valid. A conforming compiler preserves every
annotation in the normalized resource exactly as authored, emitting object keys
in code-unit order, and the serializer round-trips them. Annotations are not
inherited by nested elements.

Annotations sit alongside `tags`. `tags` remains valid in 0.x and is a candidate
for deprecation; the [annotations contract](../docs/annotations.md) defines the
full rules and the documented mapping from a tag to an annotation.

## Translations

`metadata.locale` is the source locale: the language of the text authored in the
element fields. Optional `metadata.locales` lists the target locales; it MUST NOT
contain the source locale or repeat a tag.

Every element accepts an optional `translations` attribute mapping a target
locale to field keys and translated text:

```hcl
oneOf "frequency" {
  prompt  = "How often?"
  choices = [{ value = "weekly", label = "Every week" }]
  translations = {
    fr = {
      prompt                 = "À quelle fréquence ?"
      "choices.weekly.label" = "Chaque semaine"
    }
  }
}
```

A field key addresses one human-readable field of the element: a field the
schema marks as content or plain display text. List items are addressed by
identity (`choices.<value>.label`), not position. Nested objects are equivalent
to dotted keys; the normalized resource stores flat keys in code-unit order.

The same entries may be supplied in translation files: JSON documents named
`*.translations.json`, one per target locale, keyed by element name and field
key. Translation files take precedence over inline translations, and a later
file over an earlier one. Text for a locale falls back to its parent locales
(`fr-CA` → `fr`) and then to the source text.

Translated text MUST keep the same set of `${...}` references as its source; a
difference is a `low` finding. For each target locale the verifier reports
missing translations (`medium`, once per element) and orphaned entries that match
no element or human-readable field (`medium`). The
[translations contract](../docs/translations.md) defines field keys, the file
format, fallback, diagnostics and the localization API.

A survey's order is the document's order of page positions. A declared
[page](elements/page.md) sits where its `page` block is written; a presented
element (a question, `present` or `group`) that names no page is a page of its
own, where it is written, and a `forEach` sits where it is written. Elements join a declared page with
`page = intro.id` and are ordered on it by where they are written, wherever that
is relative to other pages' content. There is no ordering attribute: `after` on
a page is an error. Routing and quotas take effect where they are written. Page
membership is not inherited from groups or loops; the
[order contract](../docs/pages.md#order) defines how groups, loops, `goto` and
randomization page their elements. Page telemetry is an
output, not an authored timing constraint; expressions using it do not create an
automatic timer or reevaluation schedule.

## Conformance and implementation boundaries

A conforming authoring tool must use these mappings, schemas and verification rules,
and preserve diagnostic source ranges. Both editor adapters use the same service.
Golden tests pin completion, hover and diagnostic behavior; full core tests pin
parsing, serialization, expressions, composition and design constraints. Normalized
IR roundtrips are required for the synthetic examples.

The generated [field catalog](fields.md), [expression reference](expressions.md),
[dynamic-field inventory](dynamic-fields.json) and [diagnostics](diagnostics.md)
connect these rules to the implementation. JSON Schema describes normalized data;
HCL mappings, semantic refinements and verifier rules supply additional constraints.
Some legacy output-member applicability remains unresolved: a member that the
registry does not rule out is not a complete, guaranteed runtime output contract.
Resource-owned output contracts take precedence where provided.
