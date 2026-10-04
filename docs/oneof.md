# oneOf authoring and answer contract

Implemented in this draft PR over shared prerequisite [PR #4](https://github.com/Questra-ai/qsl/pull/4): direct expression/comprehension choices, predicate shorthand, resource-specific input validation, minimal selected output, auxiliary answer members, provenance preservation, and exported `OneOfAnswerSchema`. Tagged expression/fromList/fromSelections IR and legacy expression wrappers remain supported. Run `examples/oneof-natural.qsl`.

This is a language/package implementation, not a respondent engine or OSP integration. The answer schema checks complete snapshot consistency; it cannot evaluate visibility, autoSet, content, membership, required other text or predicates. Consumers must perform those checks before publishing a snapshot. The lifecycle recommendations below remain consumer decisions, not tested runtime behavior. There is no termination migration.

## Implementation and migration status

- Direct `choices = Options.value` and comprehensions lower to the existing tagged expression IR. Canonical oneOf HCL emits the direct form; old wrappers remain readable.
- `validation = [{ expression = ..., message = ... }]` lowers to tagged predicate IR. Other constraint kinds, unrelated input fields/widgets, conflicting ordering controls, nested noAnswer.optional, duplicate typed values, empty prompts and reversed provenance spans now fail. Migrate min/max/regex checks to explicit boolean expressions.
- `input.orderFrom` remains supported as an expression returning an array of choice values, matching the existing ordering helper. It has ordinary lexical scope, without implicit per-choice aliases. This resolves the earlier deferred type question without removing ordering support.
- `locked` remains accepted with its existing meaning; no new forced-selection or read-only UI behavior is implemented. Consumers still need a decision before changing that behavior.
- Top-level oneOf outputs are closed: value, selected, answered, presented, otherText, noAnswer and entryTrace. Selected now describes only value and resolved label. This is an intentional draft contract change; audit consumers that used configuration properties on selected. Nested unknown properties and external untyped results remain conservatively inferred and are not exhaustive runtime proof.
- `OneOfAnswerSchema` checks value/selected agreement, answered state, exclusive opt-out, other-text attachment and trace sample shape. It is not a configuration-aware answer validator. Complete worked states below are schema-tested examples, not OSP captures.
- Provenance survives parsing and HCL serialization. Contested annotations now produce findings. A fromSelections source must be a selection-producing resource when its kind is known.
- Both editors derive types and diagnostics from the shared language service. Forward global references and lexical loop scope remain unchanged.

The remainder records the design rationale and outstanding consumer decisions. “Proposed” describes that discussion; the implemented subset and limitations above take precedence. No runtime lifecycle recommendation is silently implemented by the parser.

## 1. Make choices ordinary typed data

The smallest useful authoring form already works and should remain canonical:

```hcl
oneOf "Consent" {
  prompt = "May we continue?"
  choices = [
    { value = true, label = "Yes" },
    { value = false, label = "No" }
  ]
}
```

Use the same array-of-objects contract for literal and dynamic choices. A choice
requires `value: string | number | boolean` and `label: Content`. Optional choice
configuration is separate from those two answer identity/display fields. Require
unique values (including type: `1` differs from `"1"`); reject null values so null
can unambiguously represent no selected value. Do not add a framework-level
ChoiceList type or invent a universal resource schema. Existing Zod object/array
schemas can express the structure; resource definitions compose them with generic
expression expected/produced types, union types and constraints.

### Independent dynamic-input example

This proposal changes the receiving oneOf syntax, not the producer resource.
`Options` below is an existing compute resource with an existing value output.
It therefore demonstrates the oneOf change without requiring a new choiceList
member or accepting a separate resource proposal.

Current main, complete declaration and wrapper-based consumer:

```hcl
compute "Options" {
  type = "array"
  expression = [{ value = true, label = "Available" }, { value = false, label = "Unavailable" }]
}
oneOf "Dynamic" {
  prompt = "Choose an option."
  choices = { kind = "expression", expression = Options.value }
}
```

Proposed oneOf syntax (not accepted by the current oneOf mapper):

```hcl
compute "Options" {
  type = "array"
  expression = [{ value = true, label = "Available" }, { value = false, label = "Unavailable" }]
}
oneOf "Dynamic" {
  prompt = "Choose an option."
  choices = Options.value
}
```

The existing producer supplies an ordinary array of records. The proposed oneOf
receiving contract validates that shape, including dynamic results. Filtering can
use a normal comprehension, for example
`choices = [for option in Options.value : option if option.value == true]`.
There are no magical choice/c/item aliases on the receiving field.

| oneOf contract            | Current main                                                                                            | This proposal                                               |
| ------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Literal choices array     | Already accepted                                                                                        | Retain                                                      |
| Array expression          | Requires kind/expression wrapper                                                                        | Accept direct expression of the same structural type        |
| fromList wrapper          | Existing named dictionary lookup                                                                        | Retain; no new choiceList output is approved here           |
| Input field applicability | Broad shared input schema                                                                               | Narrow to oneOf semantics in section 2                      |
| Answer output contract    | value/answered/presented capabilities; broad selected Choice documentation; auxiliary states incomplete | Explicit member set and complete worked states in section 3 |

For carry-forward from a single prior oneOf, make cardinality and absence explicit:

```hcl
oneOf "Previous" {
  prompt = "Choose a word."
  choices = [{ value = "alpha", label = "Alpha" }, { value = "beta", label = "Beta" }]
}
oneOf "Confirm" {
  prompt = "Confirm your choice."
  choices = Previous.selected == null ? [] : [Previous.selected]
  when = Previous.selected != null
}
```

An array-producing source can be used directly when its declared output already
has the required shape. Merely having a declared name is insufficient: scalars,
termination reasons and unrelated objects are not selection arrays. No implicit
single-object-to-array conversion. The compiler should reject known wrong shapes
and unknown members; unresolved external values need runtime schema validation,
not invented static certainty.

**Ordering caveat:** `selected` does not preserve every current fromSelections
ordering/configuration behavior automatically. The proposed selected record below
is a snapshot of value and resolved label, not a copy of validation/termination/
other-specify rules. Carrying those rules forward must be deliberate. A sourceOrder
migration requires a defined source ordering output or explicit ordering expression;
this PR does not invent one. Preserve wrappers until that case has a lossless path.

## 2. Keep shared fields only where their meaning is shared

Proposed oneOf surface:

| Area                    | Recommendation                                                   | Compatibility/decision                                                                                                                  |
| ----------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Identity                | Named block; no authored kind/name fields                        | Retain                                                                                                                                  |
| Content                 | Required nonempty prompt, optional instructions                  | Stop silently replacing omitted prompt with empty text; define rich-content emptiness validation                                        |
| Choices                 | Literal or expression returning the same object array            | Remove wrapper requirement after migration; validate dynamic arrays at runtime                                                          |
| Optionality             | Retain `optional = true`; absence means required                 | Normalize false to absence                                                                                                              |
| Presentation            | `input.widget`: radio or dropdown; omit for consumer default     | Reject unrelated widgets, matrix row/column ordering and text masks on oneOf                                                            |
| Choice order            | Retain randomize and alphabetize as separate alternatives        | Reject conflicting controls instead of silent precedence; orderFrom deferred until typed ordering contract is agreed                    |
| Choice controls         | Retain lockPosition, showIf, group/groupLabel, otherSpecify      | Reject presented-choice when; exclude exclusive from oneOf                                                                              |
| Locked choice           | Do not silently retain or remove locked                          | Decide whether oneOf should allow a forced selection; prefer autoSet for skip-and-bind and a separate read-only presentation need       |
| Validation              | Prefer an array of `{ expression, message? }` boolean predicates | oneOf should not advertise string-length/regex or numeric min/max constraint variants that implicitly operate on different answer types |
| Lifecycle               | Retain when and autoSet with explicit ordering/state below       | Define behavior before changing runtime                                                                                                 |
| No answer               | Retain `{ code, label }` as separate opt-out configuration       | Propose removing nested optional flag; explicit opt-out satisfies requiredness and bypasses value predicates; needs approval            |
| Shared annotations      | Typed declared-page reference; minDwellSeconds and source        | See pages.md: placement section/slot/reviewer-label removed; choice labels and provenance remain                                        |
| Review annotations      | Keep contested as review metadata, outside answer outputs        | Either emit promised findings or correct the documentation; no runtime effect                                                           |
| Termination annotations | Out of scope; retain current contract                            | No migration, native-reference implementation or consumer change in this PR                                                             |

Proposed validation example (no `kind = "expression"` discriminator needed when
oneOf accepts only predicate constraints):

```hcl
oneOf "Rating" {
  prompt = "Choose a rating."
  choices = [{ value = 1, label = "Low" }, { value = 2, label = "High" }]
  validation = [{ expression = Rating.value >= 1, message = "Choose a valid rating." }]
}
```

`Rating.value` refers to the proposed candidate answer while validating that input,
not an earlier committed answer. `showIf` may depend on other available bindings,
but not Rating's own answer. A typed expression alone does not prove a choice is
available: membership, uniqueness, visibility and other-text constraints also need
runtime checks. Empty available choices on an active required input should produce
an explicit configuration failure, not silently skip or manufacture an answer.

## 3. Define the expression-visible answer precisely

Recommended answer contract, with names subject to review:

```text
value: T | null                       // T = union of declared choice value types
selected: { value: T, label: string } | null
answered: boolean
presented: boolean
otherText: string | null
noAnswer: string | null                // configured opt-out code
entryTrace: number[] | null            // null when disabled; [] before sampling
```

These are expression members, not a required JSON transport envelope. Bare resource
access may retain its existing value alias. `selected.label` is the resolved label
snapshot for the selected answer, not unevaluated Content source. Deliberately omit
source, showIf, terminate, grouping and input configuration from selected; these are
not respondent answers. That changes current broad Choice-shaped documentation
and requires a compatibility audit of consumers and member references.

Proposed invariants:

- A selected answer has non-null value and selected, matching by value; answered is
  true even when the value is false, zero or an empty string.
- A submitted opt-out has noAnswer set and value/selected/otherText null; answered
  is true because a response was supplied. Its code must match configuration.
- Unanswered or skipped means value/selected/otherText/noAnswer null and answered
  false. Null cannot be a choice value.
- Other text is non-null only for a selected choice that enables otherSpecify.
  Required text is checked when that choice is selected. Decide trimming/empty-text
  normalization explicitly; recommendation: trim for requiredness, preserve authored
  respondent text in storage. This is not a claim about existing behavior.
- Trace samples are nonnegative integer character lengths, not the respondent text
  or timestamps. Retention, timing and character-count convention need consumer
  agreement; this proposal does not equate length with JavaScript code units.

All following complete member sets are **proposed worked states**, not captures.
Each includes every proposed output member. No OSP field names are implied.

Answered No (tracing disabled):

```json
{
  "value": false,
  "selected": { "value": false, "label": "No" },
  "answered": true,
  "presented": true,
  "otherText": null,
  "noAnswer": null,
  "entryTrace": null
}
```

Presented but not answered (tracing enabled, no samples yet):

```json
{
  "value": null,
  "selected": null,
  "answered": false,
  "presented": true,
  "otherText": null,
  "noAnswer": null,
  "entryTrace": []
}
```

Other selected with submitted text (choice enables tracing):

```json
{
  "value": "other",
  "selected": { "value": "other", "label": "Other" },
  "answered": true,
  "presented": true,
  "otherText": "Something else",
  "noAnswer": null,
  "entryTrace": [0, 4, 9, 14]
}
```

Submitted opt-out (tracing disabled):

```json
{
  "value": null,
  "selected": null,
  "answered": true,
  "presented": true,
  "otherText": null,
  "noAnswer": "preferNot",
  "entryTrace": null
}
```

Skipped by when (tracing disabled):

```json
{
  "value": null,
  "selected": null,
  "answered": false,
  "presented": false,
  "otherText": null,
  "noAnswer": null,
  "entryTrace": null
}
```

Auto-set valid value (tracing disabled):

```json
{
  "value": 2,
  "selected": { "value": 2, "label": "High" },
  "answered": true,
  "presented": false,
  "otherText": null,
  "noAnswer": null,
  "entryTrace": null
}
```

Dynamic choices have exactly the same outputs. For an evaluated source
`[{value:true,label:"Available"},{value:false,label:"Unavailable"}]`, selecting
Available yields:

```json
{
  "value": true,
  "selected": { "value": true, "label": "Available" },
  "answered": true,
  "presented": true,
  "otherText": null,
  "noAnswer": null,
  "entryTrace": null
}
```

## 4. Make conditional and auto-set lifecycle predictable

Recommendation for each current visit/attempt:

1. Evaluate when; false means skipped. Do not execute autoSet or validate a skipped
   answer. Clear the effective answer for this attempt; retain audit history only
   in consumer storage, not in the current expression binding.
2. Resolve and validate choices and visibility in the enclosing lexical scope.
3. Evaluate autoSet.when. If true, validate autoSet.value against the available
   choice values and value predicates, bind the answer and mark answered true,
   presented false. An invalid assignment is an error, not a forced hidden answer.
4. Otherwise present the input; mark presented true. On submission validate the
   choice or permitted no-answer branch and publish one complete consistent state.

`presented` here means presented on the current attempt, not ever-presented across
history. That interpretation needs explicit acceptance because current language
comments are insufficient to settle re-entry. Revisits, back navigation, dependency
changes while editing, and invalidated saved answers need a consumer lifecycle
specification before implementation. Do not infer automatic reactive clearing from
this draft's attempt-based model.

Initially restrict autoSet to ordinary choice values: it cannot manufacture a
no-answer response or required other text. Alternative: replace value with a typed
answer object that can represent those branches. That is more general but larger;
choose only if a concrete use case requires it.

## 5. Provenance and representation boundaries

Preserve source.startLine/endLine/excerpt on resources and choices in normalized
input and canonical HCL. Validate positive ordered line ranges. Add parse → IR →
HCL → IR tests that retain it. Current mapper omission is a defect, not permission
to delete an authored field. Runtime-facing packets may intentionally omit source,
but that is a separate documented boundary, not a parser side effect.

Keep four distinct objects/concepts:

- Authored HCL: ergonomic syntax and typed references.
- Normalized resource definition: configuration plus typed expression/reference
  representation; not respondent data. Keeping existing tagged IR internally is
  an implementation option even if authoring wrappers disappear.
- Expression-visible answer: the member contract above, with explicit null states.
- OSP/render and stored answers: consumer-specific transport and persistence.
  This repository cannot certify their shape. Implementing the proposal requires
  OSP/runtime owners to map configuration, atomic answer updates, opt-out state,
  other text, telemetry and label snapshots without losing existing export data.

## 6. Alternatives and migration

| Choice | Recommended direction | Alternative / unresolved cost |
| ------ | --------------------- | ----------------------------- |

| Carry-forward | Typed selected records/arrays with explicit null/cardinality | Keep source wrappers for ordering or preserving configuration until equivalent semantics exist |
| Choice value types | Preserve string/number/boolean, infer their union | Uniform values per list simplify exports but reject currently valid mixed lists |
| Other/opt-out outputs | Explicit otherText and noAnswer members | A tagged answer union is more extensible but would require wider value/member migration |
| selected payload | Stable value/resolved-label snapshot | Full choice configuration preserves some carry-forward behavior but mixes configuration with answers |
| Validation | Predicate array without discriminator on oneOf | Keep generic tagged constraints but enforce applicability; less migration, more authored ceremony |
| Unknown members | Reject typos on known contracts | Escape hatch for external untyped data must be explicit; permissive unknown is not a verified member |

Use a versioned migration or explicit draft-breaking release decision, not silent
parser reinterpretation. Initially accept old wrappers and lower both surfaces to
one internal contract. Warn with exact source ranges; offer automatic rewrites
only when semantics are preserved. Plain expression wrappers have a direct path.
Keep fromList unless a separately approved dictionary output supplies an equivalent
replacement; this proposal does not approve that output. Carry-forward order, filters using implicit aliases,
locked behavior, auxiliary outputs and selected configuration require review.
Keep serialized IR compatibility where possible; changing output semantics still
requires consumer migration even if the IR remains byte-compatible.

Before any normative change lands, implementation acceptance must include:

- Parser/mapping positive and negative cases for direct arrays, native traversals,
  comprehensions, malformed/unknown properties and preserved provenance.
- Symbol resolution and structural typing for accepted source expressions, selected cardinality,
  dynamic object fields, wrong kinds, unknown members, nullable values and cycles.
- Runtime validation for dynamic uniqueness/membership/visibility, other text and
  opt-out branches; agreement on ordering and attempt/re-entry semantics.
- Completion, hover, definition and rename/reference behavior from the same typed
  symbols in Monaco and VS Code; HCL syntax acceptance alone is not type checking.
- Exact diagnostic spans, serialization compatibility, consumer/export regression
  fixtures and the repository's full local/editor/packaged checks.

The language/package subset is implemented and tested as described above. Consumer lifecycle, OSP/export integration, selected-payload migration and telemetry timing still require review before merging or release.

## 7. Separate choiceList proposal and optional integration

The [independent choiceList proposal, PR #3](https://github.com/Questra-ai/qsl/pull/3)
owns whether a named dictionary exposes a typed choices output, its complete
configuration shape, provenance and evaluation semantics. This PR does not decide
those questions. Current choiceList declarations exist, but Dictionary.choices is
not currently a declared expression output. Accepting this oneOf proposal alone
must not make that traversal legal or invent its type.

The following **optional integration example requires both proposals**. It is
included only to identify the dependency, not as the primary oneOf example:

```hcl
choiceList "Dictionary" {
  choices = [{ value = "alpha", label = "Alpha" }, { value = "beta", label = "Beta" }]
}
oneOf "FromDictionary" {
  prompt = "Choose a word."
  choices = [for option in Dictionary.choices : option if option.value != "beta"]
}
```

The choiceList declaration is current syntax. The .choices output belongs to the
separate choiceList decision; direct/comprehension choices input belongs to this
oneOf decision. If only this PR's design is accepted, use the existing fromList
wrapper for dictionaries or direct arrays/compute.value for dynamic inputs. If
only the choiceList design is accepted, the current expression wrapper can consume
its output. The resource PRs are siblings over shared prerequisite #4; neither depends on the other. Both now include their own package implementation.
