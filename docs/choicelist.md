# choiceList typed expression output

Implemented on this PR over shared prerequisite [PR #4](https://github.com/Questra-ai/qsl/pull/4).
This branch adds `.choices` metadata/inference, a closed top-level member contract,
resource/choice provenance retention with ordered spans, typed-unique value checks, rejection of malformed entries rather than silent data loss,
and `choiceListOutputs()` / `ChoiceListOutputsSchema` for consumers. The helper
returns detached configuration data; it does not execute templates or predicates.
Existing fromList and expression wrappers remain valid. No oneOf syntax or answer
changes and no termination migration are included. Run `examples/choicelist-output.qsl`.

The design discussion below records rationale and consumer decisions. References
to proposed `.choices` refer to the now implemented language/package contract;
OSP integration and consumer evaluation timing are not implemented by this repo.
Definition-site binding of embedded content is a consumer requirement, not an
expression evaluator supplied by the output helper. Local output mutation cannot
mutate the stored dictionary, but the returned plain data is not deeply frozen.

## Existing declaration and inputs

This complete declaration works today:

```hcl
choiceList "Dictionary" {
  choices = [
    { value = "alpha", label = "Alpha" },
    { value = "beta", label = "Beta" }
  ]
}
```

Its current normalized input is:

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

This is the resource definition, **not an expression-output object**. The proposed
change does not require a different declaration or a new resource type.

| Input                  | Current shape and behavior                                                                                        | Proposal                                                                                           |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Identity               | choiceList block plus Identifier label supplies kind/name                                                         | Retain; no authored kind/name body attributes                                                      |
| choices                | Required literal array of shared Choice records                                                                   | Retain; dynamic choiceList definitions are outside this proposal                                   |
| Choice value           | string, number or boolean                                                                                         | Preserve actual types; do not coerce codes to strings                                              |
| Choice label           | Content string                                                                                                    | Retain authored content; do not resolve templates merely by reading the dictionary                 |
| Optional Choice fields | lockPosition, locked, exclusive, terminate, otherSpecify, showIf, group/groupLabel and source                     | Preserve configuration structurally; dictionary read does not execute its behavior                 |
| Choice nested fields   | terminate.code/message; otherSpecify.prompt/required/entryTrace.intervalSeconds; source.startLine/endLine/excerpt | Retain existing authoring conventions; termination migration is explicitly out of scope            |
| Choice when            | Present in shared normalized schema, rejected by presented-choice HCL mapper                                      | Do not newly advertise it as valid dictionary authoring; address schema/authoring drift explicitly |
| Resource source        | Optional provenance span in schema, omitted by current mapper                                                     | Propose lossless retention in normalized input and canonical HCL                                   |
| Other resource fields  | No prompt, widget, answered state, resource when or autoSet                                                       | Do not add them by inheriting respondent-input behavior                                            |

The existing declaration already supports optional configuration. This separate
complete example illustrates supported shape, not all enum/value combinations:

```hcl
choiceList "ConfiguredDictionary" {
  source = { startLine = 1, endLine = 5, excerpt = "Synthetic reusable options" }
  choices = [
    {
      value = "alpha", label = "Alpha", lockPosition = true,
      group = "letters", groupLabel = "Letters",
      source = { startLine = 2, endLine = 2, excerpt = "Alpha" }
    },
    {
      value = "other", label = "Other",
      otherSpecify = { prompt = "Please specify.", required = true, entryTrace = { intervalSeconds = 0.5 } }
    }
  ]
}
```

The two source objects now survive HCL mapping and canonical round-trip in this PR. The inputs table is the full resource-field
inventory; this example need not activate mutually unrelated choice behaviors.

## Current outputs versus proposed output

Baseline [choice-list.ts](../packages/qsl-core/src/resources/choice-list.ts) has
`exposes: { presented: false, value: false, answered: false }` and no specialized
output metadata. The [member catalog](../packages/qsl-core/src/expressions/members.ts)
has no choices member. Permissive handling of unknown members is not a guarantee
that Dictionary.choices exists or has a runtime type. The separately blocked
local follow-up also does not declare this output.

| Expression member    | Current contract                                                             | Proposed contract                                                                  |
| -------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Dictionary.choices   | No declared or typed output                                                  | Read-only array of the declared Choice-shaped configuration records                |
| Dictionary.value     | Explicitly not exposed                                                       | Remain unavailable                                                                 |
| Dictionary.answered  | Explicitly not exposed                                                       | Remain unavailable                                                                 |
| Dictionary.presented | Explicitly not exposed                                                       | Remain unavailable                                                                 |
| Dictionary.selected  | No dictionary-specific output contract; legacy member handling is permissive | Reject for choiceList: selection belongs to an input                               |
| Any unknown member   | May escape diagnostics today                                                 | Reject on a known choiceList contract; no automatic reflection of all input fields |

The **complete proposed output-member set** for Dictionary is one member:

```json
{
  "choices": [
    { "value": "alpha", "label": "Alpha" },
    { "value": "beta", "label": "Beta" }
  ]
}
```

This illustrates bindings, not an OSP wire format. Dictionary.choices has type
`Array<{value: string, label: Content}>` for this declaration. A list with number
and boolean values preserves those types as a union. Optional fields retain their
structural types and presence; there is no framework-only ChoiceList value type.
The same generic object, array and expression typing used by other values should
represent this output. For ConfiguredDictionary the proposed output is:

```json
{
  "choices": [
    {
      "value": "alpha",
      "label": "Alpha",
      "lockPosition": true,
      "group": "letters",
      "groupLabel": "Letters",
      "source": { "startLine": 2, "endLine": 2, "excerpt": "Alpha" }
    },
    {
      "value": "other",
      "label": "Other",
      "otherSpecify": {
        "prompt": "Please specify.",
        "required": true,
        "entryTrace": { "intervalSeconds": 0.5 }
      }
    }
  ]
}
```

Including per-choice source above depends on approving provenance retention.
Resource-level source stays on the normalized resource definition; it is not
silently exposed as Dictionary.source. None of these examples contains actual
respondent selections, other text, opt-out data or runtime telemetry.

## Native references without the oneOf syntax change

The existing fromList form stays valid; no string migration is required here:

```hcl
choiceList "Dictionary" {
  choices = [{ value = "alpha", label = "Alpha" }, { value = "beta", label = "Beta" }]
}
oneOf "CurrentConsumer" {
  prompt = "Choose a word."
  choices = { kind = "fromList", listName = "Dictionary" }
}
```

With **only this choiceList proposal implemented**, an unchanged oneOf expression
source wrapper could consume the new output:

```hcl
choiceList "Dictionary" {
  choices = [{ value = "alpha", label = "Alpha" }, { value = "beta", label = "Beta" }]
}
oneOf "ExpressionConsumer" {
  prompt = "Choose a word."
  choices = {
    kind = "expression"
    expression = [for option in Dictionary.choices : option if option.value != "beta"]
  }
}
```

The proposed traversal resolves Dictionary as a choiceList symbol and choices as
its declared member; it does not look up a string or reinterpret a bare resource
as an array. The result here is `[{value:"alpha",label:"Alpha"}]`. This example
requires the new choiceList output, but **not** direct-expression oneOf syntax or
any proposed oneOf answer changes. It is not claimed to execute on today's main.

Conversely, direct-expression oneOf syntax can be implemented using existing
compute.value arrays without this proposal. Only the combined shorthand
`choices = Dictionary.choices` depends on both PRs. Its oneOf receiving syntax is
owned by PR #2; its producer output is owned here.

## Evaluation, scope and consumer boundary

Recommendation: reading choices returns declared configuration in document order,
without filtering, randomization, template evaluation or answer state. A read must
not mutate the dictionary. The consumer applies visibility, ordering and input
behavior explicitly. Repeated use must not share mutable respondent state.

Content and predicates inside records remain authored configuration, not ordinary
already-evaluated respondent values. Decide lexical binding before implementation:
prefer definition-site resolution for embedded references so moving a record does
not silently retarget a name. Filters around Dictionary.choices use their ordinary
expression scope. Reject unresolved/wrong-kind symbols and member typos; test
forward references, groups, loops and cycles against the accepted language scope
policy rather than introducing an unrelated namespace.

The normalized input should retain both resource/choice provenance. The expression
output contract is separate from OSP/render packets and persistence. A consumer
implementation must decide whether to copy or reference immutable definitions,
when to resolve Content, and how to preserve provenance internally while excluding
review metadata from respondent-facing packets. This repository does not implement
or certify those packet shapes or a respondent runtime.

## Decisions, alternatives and migration

- **Member spelling:** recommend explicit `.choices`; alternative `.value` would
  change the meaning of a capability explicitly absent today. Bare Dictionary
  conflates resource identity and array data; a helper call adds another convention.
- **Output projection:** recommend configuration records, not just value/label;
  otherwise dictionary consumers lose optional behavior. A separate minimal
  projection can be an ordinary comprehension. This is independent of whether
  oneOf.selected should expose answer-only snapshots in PR #2.
- **Templates and predicates:** approve definition-site binding and evaluation
  timing before promising dynamically resolved labels. The literal examples avoid
  unresolved runtime dependencies; they do not settle every dynamic case.
- **Provenance:** decide per-choice provenance exposure and fix mapper retention
  deliberately; do not equate parser loss with intentional transport omission.
- **Empty lists and duplicate codes:** define dictionary validation separately
  from a consuming input's requiredness. Recommend unique typed values; allow an
  empty reusable array, while a consuming active required input needs its own rule.
- **Compatibility:** adding choices can be additive; rejecting previously unchecked
  unknown members is a diagnostic tightening. Keep fromList and existing serialized
  input, choose version/warning policy explicitly, and audit consumer expectations.

A future implementation needs matching resource output metadata, structural typing,
symbol resolution, serialization/provenance tests, runtime consumer agreement and
shared completion/hover/definition/reference tests in both editors. Test literal,
mixed-value and configured arrays, rejected members, wrong kinds and nested scopes.
The package implementation passes build, conformance, browser, source VS Code and
packaged VSIX gates. The output helper and typed member have executable tests.
Worked consumer evaluation and OSP transport examples remain illustrative, not
runtime captures. The historical current-output comparison above refers to the
pre-migration contract; the implemented member set is the single choices output.

## Resource declaration

The `members.choices` declaration in `resources/choice-list.ts` owns the output
schema, dependent structural type, description and example. `outputSchema(members)`
derives the exported configuration validator. Public APIs are explicitly marked
`@public` and generated; no central member or portable-barrel edits are needed.
Schema-linked traversal checks templates and references once; the local verifier
retains cross-choice group-label rules. See [contributor recipe](resource-contracts.md).
