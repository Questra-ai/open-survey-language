# Freeform annotations

`annotations` is an opaque key-value bag that any element can carry. A front end
can use it to render the same canonical element differently, for example a pair
of fit questions as a mannequin. OSL stores annotations and passes them through
untouched. It never interprets them.

```hcl
oneOf "chest" {
  prompt  = "How does the jacket fit across the chest?"
  choices = [
    { value = "tight", label = "Too tight" },
    { value = "right", label = "About right" }
  ]
  annotations = {
    "ui/component" = "mannequin"
    "ui/options"   = { zone = "chest", mirrored = false }
  }
}
```

See [annotations.osl](../examples/annotations.osl) for a complete definition.

## Where annotations are allowed

Every resource kind accepts the optional `annotations` attribute: all
respondent inputs and content elements, `page`, `group`, `forEach` (loops),
data and routing elements, and the anonymous `metadata` block for study-level
annotations. Nested syntax that is not a resource (choices, quota buckets, cross
attributes, function statements) does not carry annotations in this draft;
per-choice data can be expressed on the owning element, keyed by choice value.

Annotations are not inherited. An annotation on a group, loop or page says
nothing about the elements inside it, and the language defines no merging.

## Keys

A key is a non-empty string. Keys are namespaced by convention as
`namespace/name`, for example `ui/component`: two or more `/`-separated
segments, each starting with a letter or digit and continuing with letters,
digits, `.`, `_` or `-`. The namespace identifies who defines the meaning (a
client, a vendor, a team), so that independent consumers do not collide.

The convention is recommended, not required. A key that does not follow it is
still valid and preserved; the verifier reports it as a `medium` finding
(a warning in editors and the CLI, which does not fail verification). There is
no registry of namespaces or keys, and an unknown key never produces a
diagnostic.

HCL requires quotes around a key that is not a plain identifier, so namespaced
keys are always quoted: `"ui/component" = "mannequin"`.

## Values

A value is any JSON-compatible literal: string, number, boolean, null, list or
object, nested to any depth. Values are opaque. They are not validated against
any schema beyond being JSON-compatible.

Annotations are **not expressions and are not interpolated**:

- A bare HCL expression (`"ui/hint" = age.value`, `1 + 2`) is rejected.
- A string containing an HCL template sequence (`${...}` interpolation or a
  `%{...}` directive) is rejected. It is not evaluated and it is not kept as
  text, because in HCL that syntax means "evaluate this".
- To write a literal `${` or `%{`, use the HCL escapes `$${` and `%%{`. The
  compiled value contains `${` and `%{`.

Rejection is a `parse` error located at the template sequence, or at the
`annotations` key for a bare expression or a value that is not an object.
A value that merely looks like an expression, such as `"age.value > 1"`, is an
ordinary string.

Numbers are JSON numbers; integers beyond the IEEE 754 safe range lose precision
and should be written as strings.

## What annotations can never do

Annotations never change values, validation, logic or the data contract:

- They are invisible to expressions. No output member exposes them, and a
  reference inside an annotation string is not a reference.
- They do not affect answer shapes, requiredness, choices, defaults,
  editability, ordering, routing, quotas, page membership or timing.
- Adding, changing or removing an annotation changes nothing else in the
  normalized program, and produces the same verifier findings apart from the
  advisory key-convention warning.

A consumer that ignores every annotation still conducts the same survey. A
client should ignore annotations it does not understand and render the canonical
element type.

## Normalized representation and round trip

The normalized resource carries `annotations` as an object mapping string keys to
JSON values, exactly as authored after escape decoding:

```json
{
  "kind": "oneOf",
  "name": "chest",
  "annotations": {
    "ui/component": "mannequin",
    "ui/options": { "mirrored": false, "zone": "chest" }
  }
}
```

An annotations object is an unordered map. The compiler emits its keys, and the
keys of nested objects, in code-unit order so compiled output is deterministic;
list order is preserved. `annotations = {}` is preserved as an empty object and
is distinct from an omitted attribute only in representation, not in meaning.

The serializer writes canonical HCL with every key quoted and `${` / `%{`
escaped, so HCL → IR → HCL → IR is stable for any annotation value, including
keys that share a name with an expression field (`when`, `default`).

## Relationship to `tags`

Decision: **annotations sit alongside the existing presentation `tags`**; they
do not replace them in 0.x.

`tags` (an array of opaque strings, see
[input behavior](input-behavior.md#presentation-tags)) remains valid and
unchanged on every element that accepted it. The two fields are independent:
neither is derived from the other, and an element may carry both. Both are
opaque to the language and cannot change values, validation or logic.

Use `annotations` for new presentation data. It has namespaced keys, so
independent consumers do not collide, and structured values, so a preference no
longer has to be encoded into a string. `tags` is a candidate for deprecation in
a later draft; nothing is deprecated or removed by this change, and no diagnostic
is reported for using `tags`.

### Migrating a tag to an annotation

There is no automatic rewrite: a tag's meaning is a consumer convention, so only
the consumer that defined it can choose the key. Two mappings are documented.

| Tag form                                 | Annotation                                |
| ---------------------------------------- | ----------------------------------------- |
| A component or widget name, `"radio"`    | `"ui/component" = "radio"`                |
| A `key:value` string, `"layout:compact"` | `"ui/layout" = "compact"`                 |
| A flag, `"numeric"`                      | `"ui/numeric" = true`                     |
| Any list, mechanically and without loss  | `"ui/tags" = ["radio", "layout:compact"]` |

The last row is the lossless mechanical mapping: the whole `tags` array becomes
the value of one annotation, preserving order and duplicates. A consumer can read
`annotations["ui/tags"]` exactly as it read `tags`. The `ui` namespace in this
table is an example, not a reserved name.

```hcl
# Before
oneOf "preference" {
  prompt  = "Which option do you prefer?"
  choices = [{ value = "a", label = "First option" }]
  tags    = ["radio", "layout:compact"]
}

# After
oneOf "preference" {
  prompt  = "Which option do you prefer?"
  choices = [{ value = "a", label = "First option" }]
  annotations = {
    "ui/component" = "radio"
    "ui/layout"    = "compact"
  }
}
```

During a migration both may be present; consumers decide which they read.

## Tooling

Completion offers `annotations` on every block and hover explains it. Inside an
annotations value the language service offers no expression completion, hover,
definition or references, because the content is data rather than code.
`AnnotationsSchema`, `AnnotationValueSchema` and `isNamespacedAnnotationKey` are
exported from the core for consumers that validate annotations themselves.
