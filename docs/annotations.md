# Annotations

`annotations` is a key-value bag that any element can carry. It holds
presentation: how a host might show an element, for example a pair of fit
questions as a mannequin or a single choice as a dropdown. OSL stores
annotations and passes them through. A host may use them or ignore them.

```hcl
radio "chest" {
  prompt  = "How does the jacket fit across the chest?"
  choices = [
    { value = "tight", label = "Too tight" },
    { value = "right", label = "About right" }
  ]
  annotations = {
    "osl/widget"     = "dropdown"
    "acme/component" = "mannequin"
    "acme/options"   = { zone = "chest", mirrored = false }
  }
}
```

See [annotations.osl](../examples/annotations.osl) for a complete definition.

## The rule

**An annotation never changes what OSL defines.** A host that ignores every
annotation still runs a valid survey that collects the same data.

The test for whether a setting may be an annotation: if the survey's wording
would be wrong when a host ignores the setting, it is not presentation and
cannot be an annotation. A prompt that says "highlight what you like in green"
is only true if the pen is green, so a marker's colour is a field of the
element, not an annotation.

**Nothing a respondent reads goes in an annotation.** Annotations are not
translated, so text in one would reach every respondent in the source language.
A placeholder, a label or a message is a field of the element.

## Where annotations are allowed

Every element accepts the optional `annotations` attribute: every question and
content element, `page`, `group`, `forEach`, data and routing elements, and the
anonymous `metadata` block for survey-wide annotations. Syntax inside an element
that is not itself an element (choices, quota cells, design attributes) does not
carry annotations; `annotations` on a choice is an unknown attribute.

Annotations are not inherited. An annotation on a group, loop or page says
nothing about the elements inside it, and the language defines no merging.

## Keys

A key is a non-empty string, namespaced as `namespace/name`, for example
`acme/component`: two or more `/`-separated segments, each starting with a
letter or digit and continuing with letters, digits, `.`, `_` or `-`. The
namespace identifies who defines the meaning (a host, a team, a tool), so that
independent consumers do not collide. HCL requires quotes around a key that is
not a plain identifier, so namespaced keys are always quoted:
`"acme/component" = "mannequin"`.

- **A namespace is recommended, not required.** A key without one is still
  valid and preserved; the verifier reports it as a `medium` finding (a warning
  in editors and the CLI, which does not fail verification).
- **Every namespace is open except `osl/`.** There is no registry of
  namespaces, and a key in any other namespace never produces a diagnostic.
- **`osl/` is reserved** for the keys this specification defines. Any other key
  under `osl/` is a `low` finding (an error), so a typo such as `osl/widgets` is
  not silently ignored. The namespace is matched without regard to case:
  `OSL/widget` is in it too, and is an error.

### Keys the specification defines

| Key             | Value                                                                                | Meaning                                                                                                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `osl/widget`    | A widget name, or an object such as `{ name = "cardSort", props = { columns = 2 } }` | The control a host should use to present the element, if it has one. A host without it presents the element in its usual way and collects the same data.                                       |
| `osl/multiline` | `true`                                                                               | A paragraph-sized box for a text answer. The answer is the same string either way.                                                                                                             |
| `osl/mask`      | A mask name, such as `"phone"`                                                       | Helps a respondent type, for example by adding dashes and spaces. The stored value is the unformatted one, so a mask never changes the data. A rule about the data is a `format` or `pattern`. |

Only the key is checked. The verifier never inspects the value of a defined
key, so widget and mask names are documented best practices rather than a
closed list, and a host that does not know a name presents the element in its
usual way.

### Widget names

These names are recommended for `osl/widget`, so that hosts offering the same
control call it the same thing. In the object form, `name` is the widget and
`props` holds its options.

| Name       | On                | Presentation                                     |
| ---------- | ----------------- | ------------------------------------------------ |
| `dropdown` | A single choice   | The choices in a drop-down list                  |
| `slider`   | A number          | A slider between the allowed minimum and maximum |
| `cardSort` | A grid of picks   | The rows as cards, sorted into the columns       |
| `card`     | Conjoint profiles | Each profile as a card                           |
| `table`    | Conjoint profiles | The profiles side by side in a table             |

A widget never adds a rule. A limit on how many cards a column of a card sort
takes is a field of the grid, because it is a rule about the answer, not a way
of showing it.

## Values

A value is a plain value or an object, nested as needed: any JSON-compatible
literal (string, number, boolean, null, list or object). Values are not
validated against any schema beyond being JSON-compatible.

Annotations are **not expressions and are not interpolated**:

- A bare HCL expression (`"acme/hint" = age.value`, `1 + 2`) is rejected.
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
  editability, ordering, routing, quotas, which page an element is on or timing.
- They are never translated, and a translation file cannot address them.
- Adding, changing or removing an annotation changes nothing else in the
  normalized program, and produces the same verifier findings apart from the
  findings about the annotation's own key.

A host should ignore annotations it does not understand and present the
element in its usual way.

## Normalized representation and round trip

The normalized resource carries `annotations` as an object mapping string keys to
JSON values, exactly as authored after escape decoding:

```json
{
  "kind": "radio",
  "name": "chest",
  "annotations": {
    "acme/component": "mannequin",
    "acme/options": { "mirrored": false, "zone": "chest" },
    "osl/widget": "dropdown"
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

## Diagnostics

| Condition                                                 | Level              | Located at                                      |
| --------------------------------------------------------- | ------------------ | ----------------------------------------------- |
| A bare expression or an HCL template sequence in a value  | `parse` (error)    | the template sequence, or the `annotations` key |
| A key under `osl/` that the specification does not define | `low` (error)      | the key                                         |
| A key without a namespace                                 | `medium` (warning) | the key                                         |

## Tooling

Completion offers `annotations` on every block and hover explains it. Inside an
annotations value, the language service offers the keys the specification
defines at a key of the outermost object, and hover on one of those keys
describes it. It offers no expression completion, hover, definition or
references there, because the content is data rather than code.
`AnnotationsSchema`, `AnnotationValueSchema`, `isNamespacedAnnotationKey`,
`OSL_ANNOTATION_KEYS`, `isReservedAnnotationKey` and `isDefinedAnnotationKey`
are exported from the core for consumers that check annotations themselves.
