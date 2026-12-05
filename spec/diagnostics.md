# Diagnostics — working draft 0.1.0

[Specification overview](README.md) · [Shared language rules](language.md)

The shared service runs structural checks, HCL mapping, normalized schema validation,
then the canonical verifier. CLI and both editors consume these results.

| Code                     | Severity | Condition                                                                                     |
| ------------------------ | -------- | --------------------------------------------------------------------------------------------- |
| `unknown-kind`           | error    | Unregistered resource block                                                                   |
| `unknown-attribute`      | error    | Attribute outside the kind's HCL field contract, or written outside any element               |
| `parse`                  | error    | Invalid HCL or failed HCL-to-resource mapping                                                 |
| `schema`                 | error    | Required fields, types, bounds or semantic schema refinements fail                            |
| `low`                    | error    | Low-confidence verifier finding, including invalid references, scope, shapes or control rules |
| `medium`                 | warning  | A verifier concern that needs author review                                                   |
| `condition-always-true`  | warning  | A condition the routing before it makes true for everyone who reaches it                      |
| `condition-always-false` | warning  | A condition the routing before it makes false for everyone who reaches it                     |

Annotation diagnostics: a bare expression or HCL template sequence inside
`annotations` is a `parse` error located at the template sequence (or at the
`annotations` key); a key in the reserved `osl/` namespace that the
specification does not define is a `low` finding located at that key; a key
that does not follow the `namespace/name` convention is a `medium` finding
located at that key; `"osl/mask"` on an element that also has `format` or
`pattern` is a `low` finding located at the mask key. Keys in any other
namespace produce no diagnostic, and values are never checked.

Plain-text diagnostics: an HCL template sequence in a
[plain-text field](language.md#plain-text) or a [`pattern`](language.md#patterns)
is a `parse` error located at the template sequence; a bare expression there
is a `parse` error located at the value. A bare expression written as a
choice's `value`, a group's `key` or an inline table cell is a `parse` error
located at the list that holds it.

Routing diagnostics: a `when` of a presented element, `page` or `group`, the
`when` of a `skip` or `terminate`, a `validation` expression, or a
`confirmation` `when` that the
routing before it decides for everyone who reaches it is a
`condition-always-true` or `condition-always-false` warning, located at the
condition. The message names the routing that decides it. See
[conditions the routing decides](language.md#conditions-the-routing-decides)
for what counts and the bound on the work.

Translation diagnostics: for each target locale (each locale that has any
translation), missing translations are a `medium` finding per element, located
at the element; an orphaned entry (no such element or
human-readable field) is `medium`; translated text whose `${...}` references
differ from its source is `low`. Findings about a translation file name the file
and have no source range. See [translation diagnostics](language.md#translation-diagnostics).

`verifyProgram` returns high/medium/low confidence counts and triage by program path.
High-confidence nodes are not emitted as editor diagnostics. The service treats
undeclared identifiers as low confidence. Messages preserve the verifier reasons;
editor ranges resolve program/schema paths to source blocks or attributes, falling
back to the relevant block where exact mapping is unavailable. Ranges use zero-based
UTF-16 positions in the service and editor-native conversions in adapters.

CLI exit 0 means no error diagnostics, 1 means a language error, and 2 means usage,
unsupported filename, an unreadable or malformed translation file, or I/O failure. Warnings do not cause exit 1. Static success
is not proof of runtime completion, external file validity or statistical design quality.
