# Annotations in the tooling

The language rules for annotations (what may be one, keys and the reserved
`osl/` namespace, values) are in the
[specification](../spec/language.md#annotations). This page describes how the
tooling implements them. See [annotations.osl](../examples/annotations.osl)
for a complete survey.

## Field and mapping

`ANNOTATION_FIELDS` (`shared/annotations.ts`) is spread into every kind's
schema, directly or through `ELEMENT_FIELDS`, so every kind has `annotations`. The HCL mapper reads the value as data, not as an
expression: a bare expression or a template sequence is a `parse` error,
located at the template sequence or at the `annotations` key, and the escapes
`$${` and `%%{` are decoded.

The normalized element carries `annotations` as an object of string keys to
JSON values, exactly as written, with object keys (nested ones too) in
code-unit order so compiled output is deterministic; list order is kept.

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

The serializer writes every key quoted and escapes `${` and `%{`, so HCL →
normalized → HCL → normalized is stable for any value, including keys that
share a name with an expression field (`when`, `default`).

## Checks

The verifier checks keys only: a key under `osl/` that the specification does
not define is `low`, and a key without a namespace is `medium`, each located at
the key. Values are never inspected.

## Editors and exports

Completion offers `annotations` on every block and hover explains it. Inside an
annotations value the language service offers the keys the specification
defines at a key of the outermost object, and hover on one of them describes
it. It offers no expression completion, hover, definition or references there,
because the content is data.

`AnnotationsSchema`, `AnnotationValueSchema`, `isNamespacedAnnotationKey`,
`OSL_ANNOTATION_KEYS`, `isReservedAnnotationKey` and `isDefinedAnnotationKey`
are exported from the core for consumers that check annotations themselves.
