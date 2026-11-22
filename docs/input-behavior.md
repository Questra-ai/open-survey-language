# Input initialization and editability

Every input binding accepts optional `default` and `disabled` expressions. They
use the ordinary lexical/resource scope, reference checks and inferred output
contracts. `default` must produce that input's value type; `disabled` must produce
a boolean. In HCL these are expressions, including literal values (`default = 0`,
`default = "a"`, `disabled = true`). Normalized IR stores expression source strings.
They are resource fields, not a `selection` wrapper or an `input.widget` setting.

```hcl
radio "returning" {
  prompt = "Have you taken this survey before?"
  choices = [{ value = true, label = "Yes" }, { value = false, label = "No" }]
}
radio "preference" {
  prompt = "Which option do you prefer?"
  choices = [
    { value = "a", label = "First option" },
    { value = "b", label = "Second option" }
  ]
  default = "a"
  disabled = returning.value == true
}
```

## Initialization and value ownership

The host evaluates a default once when an unanswered input instance is first
initialized. Omission or a null result leaves it unanswered. Zero and false are
values, not missing data. A default is an initial value, not a submitted response:
initialization alone does not set `answered`, finalize a page, or skip presentation.
The initial value is draft state. Existing submitted-output contracts remain intact:
for example, radio.value/selected stay null before acceptance; accepting the draft
populates the consistent submitted snapshot. A default is not a fabricated response.
The host must validate it against the input's type, available choices, bounds,
exclusivity and validation predicates before accepting it as an initial value.
It must not silently convert an invalid default into a valid submitted answer.

Reevaluation never reapplies the default over an existing answer. The host persists
an initialization marker per respondent/input instance, including after a respondent
clears an answer or explicitly opts out. Retry, resume and revisiting the same question instance reuse this
state. A new loop iteration or explicitly new response instance gets its own state.
A changed upstream default expression does not reset initialization. The exported
pure `initializeInputDefault` helper exercises this state transition on resolved,
already validated data; it does not execute expressions or integrate a server.

`autoSet` retains its separate conditional **skip-and-bind** semantics. If its
condition is true, use the existing autoSet behavior and do not present/initialize
a default on that path. A default is used on the normal input path only. A
`param` default is the value used when nothing is supplied from outside; it is not
respondent editability, and a param has no `disabled` field.

## Disabled is editability

Omitted `disabled` means editable. A true result prevents respondent edits; false
allows them. This includes selections, auxiliary answer text and opt-out controls.
Disabling an input does not hide it, clear or rewrite its value, mark it answered,
relax requiredness/validation, or change `when`, page timing or navigation. Enabling
it again preserves the existing value. No page-level disabled gate is introduced.

The server is authoritative: resolve editability using trusted current state, send
that state to the frontend, and reject attempted value changes while disabled.
Use response/version concurrency checks so a stale client cannot overwrite a value
that became disabled. An unchanged valid existing answer can still be accepted;
disabled does not itself prevent page advancement. A resolved nonboolean/null
editability result is a configuration error, not an implicit true/false value.

A required disabled input must have a valid existing or initial value before a
response can advance. A required disabled input with a missing/invalid default is
an authoring/configuration error on the initial unanswered path, not a reason to
bypass validation or force a selection. Static checks reject known wrong types,
unknown references, static choice membership/visibility, duplicate/exclusive
selections, selection bounds, literal constraints and a required input that
is unconditionally disabled with no initial answer (unless a known autoSet path
skips it). Dynamic choices, predicates and autoSet conditions can remain unresolved;
consumers must perform those checks at runtime and report an actionable error.
Static acceptance is not proof of a valid runtime answer.

Choice `locked` means preselected and non-changeable. It differs from input-level
`disabled`, which locks every choice. `lockPosition` is unrelated ordering
metadata.
