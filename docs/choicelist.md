# choiceList typed expression output

The implementation provides `.choices` metadata/inference, a closed top-level member contract,
typed-unique value checks, rejection of malformed entries rather than silent data loss,
and `choiceListOutputs()` / `ChoiceListOutputsSchema` for consumers. The helper
returns detached configuration data; it does not execute templates or predicates.
A question uses the list as `choices = dictionary.choices`, or filters or extends it
with an expression. Run `examples/choicelist-output.osl`.

The design discussion below records rationale and consumer decisions. References
to proposed `.choices` refer to the now implemented language/package contract;
OSP integration and consumer evaluation timing are not implemented by this repo.
Definition-site binding of embedded content is a consumer requirement, not an
expression evaluator supplied by the output helper. Local output mutation cannot
mutate the stored dictionary, but the returned plain data is not deeply frozen.

## Existing declaration and inputs

This complete declaration works today:

```hcl
choiceList "dictionary" {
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
  "name": "dictionary",
  "choices": [
    { "value": "alpha", "label": "Alpha" },
    { "value": "beta", "label": "Beta" }
  ]
}
```

This is the resource definition, **not an expression-output object**. The proposed
change does not require a different declaration or a new resource type.

| Input                  | Current shape and behavior                                         | Proposal                                                                           |
| ---------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Identity               | choiceList block plus Identifier label supplies kind/name          | Retain; no authored kind/name body attributes                                      |
| choices                | Required literal array of shared Choice records                    | Retain; dynamic choiceList definitions are outside this proposal                   |
| Choice value           | string, number or boolean                                          | Preserve actual types; do not coerce codes to strings                              |
| Choice label           | Content string                                                     | Retain authored content; do not resolve templates merely by reading the dictionary |
| Optional Choice fields | locked, exclusive, terminate, otherSpecify, when                   | Preserve configuration structurally; dictionary read does not execute its behavior |
| Choice nested fields   | terminate.outcome; otherSpecify.prompt/required                    | Retain existing authoring conventions                                              |
| Choice groups          | `{ key, label, order?, locked?, choices }` entries holding choices | Travel with the list; the group's key addresses its heading in translations        |
| Other resource fields  | No prompt, widget, answered state, resource when or autoSet        | Do not add them by inheriting respondent-input behavior                            |

The existing declaration already supports optional configuration. This separate
complete example illustrates supported shape, not all enum/value combinations:

```hcl
choiceList "configuredDictionary" {
  choices = [
    {
      key = "letters", label = "Letters",
      choices = [{ value = "alpha", label = "Alpha", locked = true }]
    },
    {
      value = "other", label = "Other",
      otherSpecify = { prompt = "Please specify.", required = true }
    }
  ]
}
```

The inputs table is the full resource-field
inventory; this example need not activate mutually unrelated choice behaviors.

## Current outputs versus proposed output

Baseline [choice-list.ts](../packages/osl-core/src/resources/choice-list.ts) has
`exposes: { presented: false, value: false, answered: false }` and no specialized
output metadata. The [member catalog](../packages/osl-core/src/expressions/members.ts)
has no choices member. Permissive handling of unknown members is not a guarantee
that dictionary.choices exists or has a runtime type. The separately blocked
local follow-up also does not declare this output.

| Expression member    | Current contract                                                      | Proposed contract                                                                  |
| -------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| dictionary.choices   | No declared or typed output                                           | Read-only array of the declared Choice-shaped configuration records                |
| dictionary.value     | Explicitly not exposed                                                | Remain unavailable                                                                 |
| dictionary.answered  | Explicitly not exposed                                                | Remain unavailable                                                                 |
| dictionary.presented | Explicitly not exposed                                                | Remain unavailable                                                                 |
| dictionary.selected  | No dictionary-specific output contract; member handling is permissive | Reject for choiceList: selection belongs to an input                               |
| Any unknown member   | May escape diagnostics today                                          | Reject on a known choiceList contract; no automatic reflection of all input fields |

The **complete proposed output-member set** for dictionary is one member:

```json
{
  "choices": [
    { "value": "alpha", "label": "Alpha" },
    { "value": "beta", "label": "Beta" }
  ]
}
```

This illustrates bindings, not an OSP wire format. dictionary.choices has type
`Array<{value: string, label: Content}>` for this declaration. A list with number
and boolean values preserves those types as a union. Optional fields retain their
structural types and presence; there is no framework-only ChoiceList value type.
The same generic object, array and expression typing used by other values should
represent this output. For configuredDictionary the proposed output is:

```json
{
  "choices": [
    {
      "key": "letters",
      "label": "Letters",
      "choices": [{ "value": "alpha", "label": "Alpha", "locked": true }]
    },
    {
      "value": "other",
      "label": "Other",
      "otherSpecify": {
        "prompt": "Please specify.",
        "required": true
      }
    }
  ]
}
```

These examples contain no respondent selections, other text or opt-out data.

## Using the list

A question reads the list through its output:

```hcl
choiceList "dictionary" {
  choices = [{ value = "alpha", label = "Alpha" }, { value = "beta", label = "Beta" }]
}
radio "expressionConsumer" {
  prompt = "Choose a word."
  choices = [for option in dictionary.choices : option if option.value != "beta"]
}
```

The traversal resolves dictionary as a choiceList symbol and choices as its
declared member; it does not look up a string or reinterpret a bare resource as an
array. The result here is `[{value:"alpha",label:"Alpha"}]`. The whole list is
`choices = dictionary.choices`. Its radio receiving syntax is owned by the radio
contract; its producer output is owned here.

## Evaluation, scope and consumer boundary

Recommendation: reading choices returns declared configuration in document order,
without filtering, randomization, template evaluation or answer state. A read must
not mutate the dictionary. The consumer applies visibility, ordering and input
behavior explicitly. Repeated use must not share mutable respondent state.

Content and predicates inside records remain authored configuration, not ordinary
already-evaluated respondent values. Decide lexical binding before implementation:
prefer definition-site resolution for embedded references so moving a record does
not silently retarget a name. Filters around dictionary.choices use their ordinary
expression scope. Reject unresolved/wrong-kind symbols and member typos; test
forward references, groups, loops and cycles against the accepted language scope
policy rather than introducing an unrelated namespace.

The expression output contract is separate from respondent packets and persistence. A consumer must decide when to resolve Content and how to bind embedded references. This repository does not implement or certify respondent packet shapes or a respondent runtime. A questionnaire source mapping is not part of definitions or outputs.

## Resource declaration

The `members.choices` declaration in `resources/choice-list.ts` owns the output
schema, dependent structural type, description and example. `outputSchema(members)`
derives the exported configuration validator. Public APIs are explicitly marked
`@public` and generated; no central member or portable-barrel edits are needed.
Schema-linked traversal checks templates and references once; the local verifier
checks group headings and that a choice's terminate names an `outcome`. See [contributor recipe](resource-contracts.md).
