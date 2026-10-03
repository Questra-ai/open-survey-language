# QSL bounded dialect — working draft 0.1.0

Status: accepted working draft on main; private incubation; not a released standard.
This specification covers the independently implemented subset in this repository.
It does not specify the complete proprietary QSL language. MUST/MUST NOT identify
requirements for this dialect. [Fields](fields.md) and [diagnostics](diagnostics.md)
are checked catalogs belonging to this draft. Examples and test fixtures are
executable conformance evidence. A discovered discrepancy between prose and code
is a defect to resolve by PR, not permission to silently widen the language.

## Syntax and document model

Input is HCL text. Files conventionally end in `.qsl.hcl`, `.qsl` or `.qstra`.
The pinned HCL2 parser handles braces, `key = value` attributes, literal quoted
strings/escapes, heredoc strings, decimal numbers, booleans, null, lists, object
literals and HCL comments (`#`, `//`, `/* ... */`). Duplicate attributes and malformed
HCL MUST fail. Parsing HCL does not imply accepting all HCL expressions.
Only the named blocks below are accepted; root attributes and unknown constructs
MUST fail. Attributes in a block normally occupy separate lines; objects/lists
follow HCL separator rules. No generic expression evaluation is performed.

```hcl
metadata {
  name = "Weekend activities"
  locale = "en-US"
}
oneOf "Eligible" {
  prompt = "Are you eligible?"
  choices = [{ value = true, label = "Yes" }, { value = false, label = "No" }]
}
```

`metadata` is anonymous; other resources have one quoted stable identifier.
Input IDs match `[A-Za-z][A-Za-z0-9_]{0,63}` and MUST be unique. Resource order is
source order. Choice/item order is authored order. Labels are display text, never
identities. Unknown fields and wrong field types MUST be diagnosed rather than
ignored. At least one input is required by whole-definition verification.

## Resource and answer types

| Resource          | Required shape / behavior                                                                                                          |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| metadata          | Name string; locale defaults to `en-US`                                                                                            |
| oneOf             | Prompt and nonempty static choice list, or supported fromSelections object; scalar answer                                          |
| manyOf            | Same choice forms; array answer; optional nonnegative integer min and positive integer max                                         |
| matrix            | Prompt, 1–20 stable string rows, 2–6 typed columns, `answer = {kind="pickOne"}`; row-ID to column-value answer map                 |
| maxdiffPick       | Prompt, at least two fixed typed items, distinct leftLabel/rightLabel; answer `{most, least}` with distinct offered values         |
| conjointPick      | Prompt, fixed full profile maps, required `tutorial` metadata; answer modeled as `{profileId}` with optional explicit null profile |
| terminationReason | Identifier, explicit disposition `complete`, `screenOut` or `overQuota`; optional literal label                                    |
| terminate         | Identifier, declared code; optional boolean when and literal message                                                               |

Static choice objects require `value` and `label`; value is string, finite number
or boolean. Typed equality distinguishes `1`, `"1"` and `true`. Duplicate typed
values fail. The optional `exclusive` flag is allowed on manyOf choices and means
that choice must be selected alone. Choice-level `terminate = {code, message?}`
is described below. The CLI verifies definitions, not respondent payloads.
Answer shapes describe the language model and verifier's reachable-state model;
this repository does not ship an HTTP survey engine or answer-submission endpoint.

Inputs share prompt, optional instructions, optional boolean `optional`, and
literal section/page strings. Requiredness defaults to required. An unanswered
optional input is null; false and zero are answered values. A required manyOf
must contain at least one offered choice even when min defaults to zero. Maximum
must not exceed static availability and minimum must be reachable under exclusive
constraints. Dynamic subsets cap maximum by availability and are checked on all
reachable dependent states. Gated or optional inputs infer nullable answer types.

Matrix only implements literal pickOne rows/columns, without expressions or
multi-cell scoring. Conjoint is a fixed task with at least two attributes, two levels per attribute, and two profiles: `tutorial.attributes` supplies typed
levels and labels, `tutorial.alternatives` stable IDs/labels aligned by position
with profiles. Every profile supplies every declared attribute and uses a declared
level. `includeNoneOption` defaults false; noneLabel requires it; `display` is card
(default) or table. Explicit none differs from an unanswered optional task.
No statistical design generation, estimation or randomization is implied.

**Inherited teaching extensions:** input `tags` is an inert string array of
presentation hints (at most 16 nonempty literal strings of at most 128 characters); unknown tags have no semantic effect. Conjoint `tutorial`
metadata is required by this dialect and is not asserted to be a production QSL
field. These extensions remain explicitly named to avoid disguising the source
subset as a broader standard.

## References, predicates and piping

Only earlier oneOf/manyOf inputs expose answer bindings. `Q.value` has a scalar
literal-code union for oneOf and an array of that union for manyOf. `Q.answered`
is boolean. Forward, self, unknown and wrong-kind references MUST fail; the
compiler never reorders declarations. Termination reasons are document-wide
rather than prior-answer bindings.

The bounded predicate grammar is:

```text
predicate := literal | Q.value | Q.answered | '(' predicate ')'
           | '!' predicate | predicate ('==' | '!=' | '&&' | '||') predicate
           | contains(Q.value, offeredLiteral)
```

Operators follow conventional precedence: unary !, equality, &&, ||. Each `when`
MUST type-check as boolean. Equality is strict; no string/number/boolean coercion.
Literal strings, finite decimal numbers, booleans and null are accepted where
well-typed. contains requires a prior manyOf and a typed offered literal.
Nullable arrays require a definite-answer guard, e.g.
`Q.answered && contains(Q.value, "walking")` or `Q.value != null && contains(...)`.
An unrelated guard or OR does not narrow the array type. Arithmetic, indexing,
arbitrary calls, comprehensions and user code are outside this grammar.

Prompt/instructions support `${Q.value}`, `${Q.answered}`, and the oneOf slot
`${Q.selected.label}`. Only scalar values are formatted. Every rendered slot must
have a value on every reachable path to its consumer. Arrays, arbitrary properties,
functions, dynamic choice labels and interpolated termination messages fail.
The output is text; HTML interpretation is outside this specification.

## Subsets and termination

```hcl
manyOf "Activities" {
  prompt = "What do you enjoy?"
  choices = [{value="walk",label="Walking"},{value="read",label="Reading"}]
}
oneOf "Favourite" {
  prompt = "Choose your favourite."
  choices = {kind="fromSelections",sourceName="Activities",order="sourceOrder"}
}
```

fromSelections requires an earlier manyOf. It retains only selected typed codes
and their original labels. Chains retain the original typed domain. Order may be
omitted, sourceOrder or docOrder; these coincide without randomization. Submitted
array order never changes the offered order. Filter, align and random variants
are unsupported. Routing flags do not migrate into carried choices. A reachable
required subset whose minimum cannot be satisfied MUST fail whole-definition
verification, even if its static inherited catalog looks large enough.

A terminate resource ends the modeled path if reached and its optional when is
true (omitted means enabled). Its code must name a declared terminationReason.
Choice termination occurs after a valid answer; the first selected terminating
choice in authored order wins. Multiple flags do not depend on answer-array order.
The first reached termination wins and stops that path. Falling off the document
is ordinary completion. OSP wire vocabulary/session state are outside QSL.

## Verification and limits

The shared service and CLI use `analyzeExecutable`, which first parses HCL, then
checks schema/types/references, then enumerates reachable dependent answer states.
It checks predicates, piped values and dynamic subsets, stopping terminated paths.
Independent static/matrix/research answers do not multiply states because this
profile cannot reference their values. Unknown constructs fail even in unreachable
branches. No execution plan is returned on error.

Lower-level APIs exist: `analyze` is the static subset; `analyzeAuthoring` supplies
structural/type analysis without whole-path admission. Neither substitutes for
`analyzeExecutable`. Internal output profile names `qsl-authoring` and
`qsl-executable` are tooling report discriminators, not extra source syntax.

Admission limits: 262144 JavaScript string characters, 256 resource blocks,
4096 expression characters, 256 expression tokens, 16384 characters and 64 slots
per content field, 16 choices in dependent multiselects, 20000 reachable validation
steps. Limit violations are errors, never partial success. Validation counts
measure work, not a proof score. This is deterministic bounded verification with
tests, not a formal proof of software correctness or immunity to infrastructure
failure. Source coordinates are UTF-16 offsets, start inclusive/end exclusive;
editor adapters convert them to host positions. Diagnostic severity is error or
warning, with stable code, message and span. Exact parser wording may vary only
with an explicitly reviewed dependency change.

## Deliberately unsupported

Other resource kinds (including scalar/free text), list declarations, loops,
groups/randomize, Choice.group, general expressions, arbitrary JavaScript,
forward DAG scheduling, array-to-text formatting, prompt HTML behavior, statistical
sampling/cross/design generation, and proprietary AI authoring knowledge are not
implemented. Editor completion is tolerant while typing but never authorizes an
unsupported construct. A production-language feature is not accepted merely
because its name appears in an example, discussion or upstream HCL documentation.
