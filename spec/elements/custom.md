# `custom` — Something no other element describes

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Something a questionnaire asks for that no OSL element can describe. It gives the thing a name, a place in the order, wording, and data that later logic can read.

**Use the most specific real element, and `custom` only when none fits.** A host can check, test and translate a real element; it can do none of that for a component the language does not know. When a standard question should only look or behave differently, keep the question and add an [annotation](../language.md#annotations): a host that ignores an annotation still shows a valid question. `custom` is for when no element describes the thing at all.

## Inputs

```hcl
radio "S1" {
  prompt  = "Which shelf did you see?"
  choices = [{ value = 1, label = "Full" }, { value = 2, label = "Compact" }, { value = 3, label = "Neither" }]
}

custom "Q5" {
  prompt       = "Click on up to three products that catch your eye."
  instructions = "Take your time. There are no right or wrong answers."
  component    = "acme/heatmap-click"
  when         = S1.value != 3

  props = {
    image     = S1.value == 1 ? file("shelf-full.png").url : file("shelf-compact.png").url
    maxClicks = 3
  }

  outputs = {
    count   = { type = "integer", minimum = 0, maximum = 3 }
    regions = { type = "array", items = { type = "string" } }
    clicks  = { type = "array" }
  }

  validation = [
    { expression = length(Q5.clicks) == Q5.count }
  ]
}

var "sawOurBrand" {
  expression = contains(Q5.regions, "acme")
}
```

| Field          | Required | Meaning                                                                                                                                                   |
| -------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `component`    | Yes      | The name of the thing to render, without spaces. OSL does not know what it is; it matches a component registered with whoever renders the survey.         |
| `props`        | No       | What the component is given: a map of names to [expressions](../language.md#expressions-and-references), which may read earlier answers and stored files. |
| `outputs`      | Yes      | What the component records: at least one output name, each with a JSON Schema in the subset below.                                                        |
| `prompt`       | No       | Wording shown with the component. Translated like any other.                                                                                              |
| `instructions` | No       | Answering guidance. Translated like any other.                                                                                                            |
| `validation`   | No       | `{ expression, message? }` rules, as on every question.                                                                                                   |
| `optional`     | No       | `true` lets the respondent leave it unanswered; it is required by default.                                                                                |
| `messages`     | No       | `required`: the wording shown when a required element is left unanswered. A custom element can fail in no other built-in way.                             |
| `when`         | No       | The condition under which the element is presented.                                                                                                       |

Props and outputs are **the contract between the survey and a component the language has never heard of.** OSL cannot check props against the component; the host that knows the component does, when the survey is published or compiled. **A host that does not know the component cannot render it.** It reports that, and may still create typed placeholders from `outputs` so that the rest of the survey keeps working.

Props are expressions and are never translated, so wording a respondent reads belongs in `prompt` or `instructions`, not in a prop. A prop that passes a stored file names it with an explicit member, such as `file("shelf.png").url`; every file a prop names is listed with the survey's other [files](../language.md#files).

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated in a [translation file](../language.md#translations): `prompt`, `instructions`, `validation.<n>.message` and `messages.required`.

### Output schemas

Each output is declared with real [JSON Schema](https://json-schema.org/), the vocabulary component authors already know and that every language can validate. Only this subset is accepted:

| Keyword                  | Applies to                    | Value                                                              |
| ------------------------ | ----------------------------- | ------------------------------------------------------------------ |
| `type`                   | every schema; required        | One of `string`, `integer`, `number`, `boolean`, `array`, `object` |
| `enum`                   | `string`, `integer`, `number` | A nonempty list of distinct values of that type                    |
| `minimum`, `maximum`     | `integer`, `number`           | Numbers; `minimum` does not exceed `maximum`                       |
| `minLength`, `maxLength` | `string`                      | Whole numbers of at least 0                                        |
| `items`                  | `array`                       | One schema for every item                                          |
| `minItems`, `maxItems`   | `array`                       | Whole numbers of at least 0                                        |
| `properties`, `required` | `object`                      | A map of names to schemas; a list of those names                   |

Any other keyword, `pattern` included, is an error located at that keyword, and so is a keyword on a type it does not apply to. An output may be declared loosely (`{ type = "array" }`) or in full; the more that is declared, the more a host checks. An output may not be called `answered` or `presented`, and its name is an identifier.

## Outputs and dependencies

A custom element exposes exactly the outputs it declares, plus `answered` and `presented`. Later expressions read each output by name, `Q5.count`, and are checked against the type its schema gives:

| Schema type | Expression type                                                                          |
| ----------- | ---------------------------------------------------------------------------------------- |
| `string`    | string                                                                                   |
| `integer`   | integer                                                                                  |
| `number`    | number                                                                                   |
| `boolean`   | boolean                                                                                  |
| `array`     | a list of its `items` type, or of unknown values when `items` is not declared            |
| `object`    | an object with its declared `properties`, optional unless `required`, and open to others |

Every output is null until the element is answered. Reading an output the element does not declare, `.value` included, is an error. `answered` is true once the component's outputs were accepted; `presented` is true when execution reached the element and its `when` held.

**What a host accepts.** A host validates what comes back from the component, not what the component does on screen:

1. Only declared outputs are accepted, every declared output is present, and each value matches its schema. `customOutputsJsonSchema` turns an element's `outputs` into one JSON Schema object that an off-the-shelf validator can apply: an object whose `properties` are the outputs, all `required`, with no additional properties. The keywords in the subset mean the same in every current JSON Schema draft.
2. Every `validation` expression must hold, read against the returned outputs. A rule with a `message` is shown to the respondent so they can correct the answer; a rule without one is rejected like a schema failure.

Nothing about a component can be inferred, so a test plan has to state what to expect of each custom element explicitly.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#custom).
- [Complete normalized input schema](../schemas/custom.json) and [output schema](../outputs/custom.json) for `answered` and `presented`. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
