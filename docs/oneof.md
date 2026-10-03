# oneOf: proposed authoring and answer contract

**Draft for discussion, not implemented or normative.** This document proposes
oneOf changes against remote main `bc825bae0c3109564e1fd1723413bd5236d4a51c`.
The executable schema, parser, verifier, editor behavior and generated catalogs
remain unchanged. Examples marked proposed need future implementation. This PR
contains none of the separately blocked native-termination or generic-validation
implementation. It does not propose a termination migration or review another kind.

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

Current main: complete declarations and wrapper-based consumers. `Dictionary`
is the name of an existing `choiceList`, not a new resource kind. `Options` is
an existing compute resource. These two producers are included so neither
consumer depends on an unexplained symbol.

```hcl
choiceList "Dictionary" {
  choices = [
    { value = "alpha", label = "Alpha" },
    { value = "beta", label = "Beta" }
  ]
}
compute "Options" {
  type = "array"
  expression = [{ value = true, label = "Available" }, { value = false, label = "Unavailable" }]
}
oneOf "FromDictionary" {
  prompt = "Choose a word."
  choices = { kind = "fromList", listName = "Dictionary", filter = choice.value != "beta" }
}
oneOf "Dynamic" {
  prompt = "Choose an option."
  choices = { kind = "expression", expression = Options.value }
}
```

Proposed equivalent consumers, with their unchanged declarations repeated to make
this example self-contained. **The new part is the choiceList `.choices` expression
output and direct expression/comprehension input to oneOf, not the declaration.**
This complete proposed example is not accepted by the current oneOf mapper.

```hcl
choiceList "Dictionary" {
  choices = [
    { value = "alpha", label = "Alpha" },
    { value = "beta", label = "Beta" }
  ]
}
compute "Options" {
  type = "array"
  expression = [{ value = true, label = "Available" }, { value = false, label = "Unavailable" }]
}
oneOf "FromDictionary" {
  prompt = "Choose a word."
  choices = [for option in Dictionary.choices : option if option.value != "beta"]
}
oneOf "Dynamic" {
  prompt = "Choose an option."
  choices = Options.value
}
```

The current declaration normalizes to this **input definition**, not an
expression-output object:

```json
{
  "kind": "choiceList",
  "name": "Dictionary",
  "choices": [
    { "value": "alpha", "label": "Alpha" },
    { "value": "beta", "label": "Beta" }
  ]
}
```

| Contract                                         | Current main                                | This proposal                                                  |
| ------------------------------------------------ | ------------------------------------------- | -------------------------------------------------------------- |
| `choiceList "Dictionary" { choices = [...] }`    | Existing resource and authored array field  | Unchanged                                                      |
| `{ kind = "fromList", listName = "Dictionary" }` | Existing lookup/splice input form           | Retained during migration                                      |
| `Dictionary.choices` in expressions              | No declared member or typed output contract | New array output, structurally matching declared choices       |
| Dictionary `.value`, `.answered`, `.presented`   | Explicitly not exposed                      | Remain unavailable; it is a dictionary, not a respondent input |
| `choices = <array expression>` on oneOf          | Requires an expression source wrapper       | Proposed direct expression input                               |

For this literal declaration, the **proposed** Dictionary.choices result is
`[{value:"alpha",label:"Alpha"},{value:"beta",label:"Beta"}]`, of structural type
`Array<{value: string, label: string}>`. The comprehension then supplies only
`[{value:"alpha",label:"Alpha"}]` to FromDictionary. If Alpha is selected, the
separate oneOf answer contract proposed below yields `value = "alpha"` and
`selected = {value:"alpha",label:"Alpha"}`. The dictionary array itself is not
an answer and has no answered/presented lifecycle.

For choices with optional configuration, the proposed dictionary output carries
that configuration as ordinary fields; it does not silently execute visibility
or randomization. The consuming input applies those rules. Dynamic label/content
resolution timing requires consumer agreement before implementation; the literal
example above introduces no such dependency.

Evidence on current main: [choice-list.ts](../packages/qsl-core/src/resources/choice-list.ts)
declares `choices: z.array(ChoiceSchema)` as input and
`exposes: { presented: false, value: false, answered: false }`, with no specialized
output metadata. [members.ts](../packages/qsl-core/src/expressions/members.ts)
contains no `choices` member. Legacy permissive unknown-member handling may fail
to diagnose a traversal; that is not a declared or implemented output contract.
The separately blocked local follow-up also does not add this choiceList output;
this PR neither includes nor depends on that implementation.

`Dictionary.choices` is a proposed typed member on a resolved choiceList symbol,
not a string lookup or implicit conversion of a resource into data. Exposing that
member is the narrow dependency needed for this oneOf source syntax; it is not
currently a supported output. `Options.value` must produce the same structural
array. Filters use ordinary lexical comprehension variables, without magical
`choice`/`c`/`item` aliases on the receiving field.

For carry-forward from a single prior oneOf, make cardinality and absence explicit:

```hcl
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
| Shared annotations      | Retain section/page/slot/label/minDwellSeconds and source        | Grouping strings are not resource references; provenance must survive normalization                                                     |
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

| Choice                | Recommended direction                                        | Alternative / unresolved cost                                                                                                 |
| --------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| List references       | Explicit Dictionary.choices plus ordinary expressions        | Bare Dictionary is shorter but conflates a resource symbol with an array; a choices(...) helper introduces another convention |
| Carry-forward         | Typed selected records/arrays with explicit null/cardinality | Keep source wrappers for ordering or preserving configuration until equivalent semantics exist                                |
| Choice value types    | Preserve string/number/boolean, infer their union            | Uniform values per list simplify exports but reject currently valid mixed lists                                               |
| Other/opt-out outputs | Explicit otherText and noAnswer members                      | A tagged answer union is more extensible but would require wider value/member migration                                       |
| selected payload      | Stable value/resolved-label snapshot                         | Full choice configuration preserves some carry-forward behavior but mixes configuration with answers                          |
| Validation            | Predicate array without discriminator on oneOf               | Keep generic tagged constraints but enforce applicability; less migration, more authored ceremony                             |
| Unknown members       | Reject typos on known contracts                              | Escape hatch for external untyped data must be explicit; permissive unknown is not a verified member                          |

Use a versioned migration or explicit draft-breaking release decision, not silent
parser reinterpretation. Initially accept old wrappers and lower both surfaces to
one internal contract. Warn with exact source ranges; offer automatic rewrites
only when semantics are preserved. Plain expression wrappers and fromList without
ordering are straightforward. Carry-forward order, filters using implicit aliases,
locked behavior, auxiliary outputs and selected configuration require review.
Keep serialized IR compatibility where possible; changing output semantics still
requires consumer migration even if the IR remains byte-compatible.

Before any normative change lands, implementation acceptance must include:

- Parser/mapping positive and negative cases for direct arrays, native traversals,
  comprehensions, malformed/unknown properties and preserved provenance.
- Symbol resolution and structural typing for named lists, selected cardinality,
  dynamic object fields, wrong kinds, unknown members, nullable values and cycles.
- Runtime validation for dynamic uniqueness/membership/visibility, other text and
  opt-out branches; agreement on ordering and attempt/re-entry semantics.
- Completion, hover, definition and rename/reference behavior from the same typed
  symbols in Monaco and VS Code; HCL syntax acceptance alone is not type checking.
- Exact diagnostic spans, serialization compatibility, consumer/export regression
  fixtures and the repository's full local/editor/packaged checks.

No such implementation is claimed by this documentation PR. First review the
minimal choices surface, selected payload, auxiliary member names and lifecycle
recommendations; keep disagreements here before reviewing another resource.
