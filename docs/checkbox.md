# checkbox authoring and answer contract

`checkbox` is the multi-select counterpart of `radio`. See the complete runnable
[example](../examples/checkbox-answer.osl). This contract covers OSL
language/tooling and pure validation libraries, not a respondent server or OSP.

## Authoring

A nonempty prompt and choices are required. Choice values preserve string, number
and boolean identity: `1`, `"1"`, `true` and `"true"` are different values. Static
and resolved choice lists must have unique values by type and value.

`choices` is a literal list or any expression that produces a list of choices:
`brands.choices` for a shared list, `Q1.selected` for earlier picks, a `for` with a
condition for a subset, and `concat(...)` to add choices. A literal list holds
choices (entries with a `value`) and groups `{ key, label, order?, locked?, choices }`;
values are unique across the whole list, groups included.

Shared behavior matches radio: resource `when` controls visibility, `default`
initializes an unanswered draft once, `disabled` controls editing without clearing
or hiding, and `autoSet` conditionally skips presentation and binds an array value.
Defaults preserve edits/clears on retry or resume; they are not submitted answers.
In the example the question is nested in the `preferences` page.

`min` must be a positive integer and defaults to 1; `max` is a positive integer
and defaults to unlimited. `min = 0` is invalid even on an optional question,
`max = 0` is invalid, and min must not exceed max. `optional = true` is the only
way to permit omitted or empty selections. It bypasses the selection minimum only
for zero selections: with `min = 2`, an optional question accepts zero or at least
two choices, never exactly one. Nonempty answers still satisfy min/max; optional
empty answers still satisfy custom predicates and all other applicable constraints.
A required question rejects submitted `[]`, including when min is omitted.

Explicit `default = []` is diagnosed for required questions under the existing
invalid-default policy. It is allowed for optional questions (including min > 1),
but remains draft initialization, not a submitted answer. Omit default to begin
with an unanswered required draft. Nonempty defaults must satisfy min/max and
known membership/exclusivity/predicate checks. Unknown dynamic defaults remain
subject to host validation; no runtime evaluation is introduced.

An exclusive selection must stand alone;
it does not silently bypass min/max. Do not configure a minimum above one if an
exclusive choice must be usable. Choice `locked` keeps a choice in its written
position when the list is reordered; on a group it keeps the whole group in place.

`validation` accepts only boolean `{ expression, message? }` predicates, the one
form of validation rule on every element. During submission predicates
address the candidate value. There is no opt-out field: "Don't know" or "None of
these" is a choice with `exclusive = true`.

`order` is one of `shuffle`, `alphabetical`, `rotate` and `flip`. It arranges the
top-level entries, moving a group as one unit; a group's own `order` arranges its
choices, and a group inherits nothing from the question. A choice's
`terminate = true` or `terminate = { outcome = name, message = "…" }`, both fields
optional, ends the survey: under that `outcome`, or the built-in `screenOut`
when none is named, with the message replacing the outcome's for this exit.

## Complete expression-visible outputs

The page/resource-owned output map drives inference, member validation, completion,
hover, schema generation and `CheckboxAnswerSchema`. For choice value type T:

```text
value: T[] | null
selected: { value: T, label: string, otherText: string | null }[]
choices: the choices and groups as written
shown: the choices in the order this respondent saw them
answered: boolean
presented: boolean
```

`selected` contains only respondent answer information; labels are resolved
snapshots. No `when`, grouping, termination, exclusive or otherSpecify configuration
is included. Values and selected records have identical lengths, typed identities
and order, with no repeated typed identity. Array order is pick order: each
remaining pick is ordered by when it was last made. The picks in shown order are
`[for c in pick.shown : c if contains(pick.value, c.value)]`.

Per-choice records avoid object-key coercion: number `1` and string `"1"` can each
have their own text. There is no top-level `otherText` member.
Use `pick.selected[0].otherText` (after checking length), or a comprehension such
as `[for c in pick.selected : c.otherText]`. Direct array broadcasting like
`pick.selected.label` remains invalid.

| State                           | value          | selected               | answered |
| ------------------------------- | -------------- | ---------------------- | -------- |
| Unanswered/skipped              | null           | []                     | false    |
| Submitted empty (optional only) | []             | []                     | true     |
| Submitted selections            | nonempty array | matching clean records | true     |

`presented` is independent: false can represent skipped/uninstantiated input or a
valid auto-set answer. It is not proof of reading or browser visibility. The schema
does not schedule visits, infer presentation or choose a host's revisit policy.

Required other text is checked only for selected choices that request it. Pure
validation trims for nonempty checking but preserves the original submitted string.
Text for a choice without otherSpecify is invalid.

## Pure validation and host boundary

`CheckboxAnswerSchema` checks the answer part of the outputs (`value`, `selected`,
`answered`, `presented`): its shape and cross-field consistency, including
empty/null distinctions and typed uniqueness.
`checkboxAnswerSchemaFor(resource, resolvedVisibleChoices)` additionally checks count
bounds, visible-choice membership, exclusivity and required other text. It rejects
invalid bounds/duplicate resolved choices when constructed. Pass already resolved
visible choices with resolved labels (groups are opened); this function does not
evaluate `when`, choices, content or predicates.
Pending snapshots remain legal even on required inputs: the host decides when to
require submission. The structural schema can represent empty arrays because optional
questions permit them; only the resource-specific helper knows requiredness. Pass
`optional` as well as bounds to that helper. It rejects submitted empty arrays for
required questions and applies the positive default minimum of one.

Hosts still resolve availability, enforce locked/disabled behavior, evaluate custom
predicates and autoSet, validate candidate defaults, persist answers atomically,
and map transports/exports. Value-only default/autoSet cannot manufacture required
other text; a host must reject such an invalid resolved candidate.
The library helpers and worked JSON fixtures are deterministic validations, not
runtime captures or evidence of production integration. OSP is unchanged.
