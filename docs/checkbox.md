# checkbox authoring and answer contract

`checkbox` is the multi-select counterpart of `radio`. See the complete runnable
[example](../examples/checkbox-answer.osl). This pre-release alignment changes OSL
language/tooling and pure validation libraries, not a respondent server or OSP.

## Authoring

A nonempty prompt and choices are required. Choice values preserve string, number
and boolean identity: `1`, `"1"`, `true` and `"true"` are different values. Static
and resolved choice lists must have unique values by type and value.

Inline arrays, direct expressions/comprehensions, and the existing tagged
`fromList`, `fromSelections` and `expression` sources are supported. Carry-forward
sources must be selection-producing radio/checkbox/rank resources. Carry-forward
configuration remains separate from clean answer snapshots; use the source wrapper
when configuration is needed, or explicitly project value/label into new choices.

Shared behavior matches radio: resource `when` controls visibility, `default`
initializes an unanswered draft once, `disabled` controls editing without clearing
or hiding, and `autoSet` conditionally skips presentation and binds an array value.
Defaults preserve edits/clears on retry or resume; they are not submitted answers.
Opaque `tags` describe frontend presentation. `page = preferences.id` references a
page namespace whose telemetry is shared by the question. There is no question
clock, minimum-dwell field or automatic reevaluation schedule.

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
exclusive choice must be usable. Choice `locked` retains preselected/non-changeable
meaning; hosts enforce it separately from `lockPosition` display ordering.

`validation` accepts only boolean `{ expression, message? }` predicates (the old
`kind = "expression"` wrapper remains accepted). During submission predicates
address the candidate value. `noAnswer = { code, label }` is a separate explicit
opt-out: it satisfies requiredness and bypasses selection-count/value predicates.
Opt-out is not an exclusive
ordinary choice: the latter still has a selected value and is subject to bounds.

`input` accepts only choice-order fields: `randomize`, `alphabetize`, `orderFrom`.
Choose at most one active ordering mechanism. The boolean, string and structured
randomize forms include grouped ordering. `orderFrom` must produce an
array of typed choice values. Matrix axes, masks and widget fields are rejected.
The pending global ordering redesign is not implemented. Choice group/groupLabel
and termination-code strings retain their current contracts.

## Complete expression-visible outputs

The page/resource-owned output map drives inference, member validation, completion,
hover, schema generation and `CheckboxAnswerSchema`. For choice value type T:

```text
value: T[] | null
selected: { value: T, label: string, otherText: string | null,
            entryTrace: number[] | null }[]
answered: boolean
presented: boolean
noAnswer: string | null
```

`selected` contains only respondent answer information; labels are resolved
snapshots. No showIf, grouping, termination, exclusive or otherSpecify configuration
is included. Every record includes both nullable auxiliary fields. Values and
selected records have identical lengths, typed identities and order, with no
repeated typed identity. Array order is the host's submitted selection order,
not a ranking claim. Display-order randomization does not change choice identities.

Per-choice records avoid object-key coercion: number `1` and string `"1"` can each
have their own text and trace. Top-level `otherText`/`entryTrace` are not members.
Use `pick.selected[0].otherText` (after checking length), or a comprehension such
as `[for c in pick.selected : c.otherText]`. Direct array broadcasting like
`pick.selected.label` remains invalid.

| State                           | value          | selected               | answered | noAnswer        |
| ------------------------------- | -------------- | ---------------------- | -------- | --------------- |
| Unanswered/skipped              | null           | []                     | false    | null            |
| Submitted empty (optional only) | []             | []                     | true     | null            |
| Submitted selections            | nonempty array | matching clean records | true     | null            |
| Explicit opt-out                | null           | []                     | true     | configured code |

`presented` is independent: false can represent skipped/uninstantiated input or a
valid auto-set answer. It is not proof of reading or browser visibility. The schema
does not schedule visits, infer presentation or choose a host's revisit policy.

Required other text is checked only for selected choices that request it. Pure
validation trims for nonempty checking but preserves the original submitted string.
Text for a choice without otherSpecify is invalid. Trace samples, if supplied, are
nonnegative integer character lengths per selected other-specify choice. `null`
means no trace supplied; `[]` means an enabled trace has no samples. Non-null
samples require trace configuration. Enabling an existing optional trace does not
create a new client reporting obligation; the validator accepts null. No sampling,
timing, character-count convention, retention or collection runtime is implemented.

## Pure validation and host boundary

`CheckboxAnswerSchema` checks the complete snapshot's shape and cross-field
consistency, including empty/null/opt-out distinctions and typed uniqueness.
`checkboxAnswerSchemaFor(resource, resolvedVisibleChoices)` additionally checks count
bounds, visible-choice membership, exclusivity, configured opt-out code, required
other text, and trace enablement. It rejects invalid bounds/duplicate resolved
choices when constructed. Pass already resolved visible choices with resolved
labels; this function does not evaluate showIf, choices, content or predicates.
Pending snapshots remain legal even on required inputs: the host decides when to
require submission. The structural schema can represent empty arrays because optional
questions permit them; only the resource-specific helper knows requiredness. Pass
`optional` as well as bounds to that helper. It rejects submitted empty arrays for
required questions and applies the positive default minimum of one.

Hosts still resolve availability, enforce locked/disabled behavior, evaluate custom
predicates and autoSet, validate candidate defaults, persist answers atomically,
and map transports/exports. Value-only default/autoSet cannot manufacture required
other text or an opt-out; a host must reject such an invalid resolved candidate.
The library helpers and worked JSON fixtures are deterministic validations, not
runtime captures or evidence of production integration. OSP is unchanged.
