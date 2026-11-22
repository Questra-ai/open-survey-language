# `radio` — Choose one option

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Collects one typed choice from a literal list or an expression.

## Inputs

Configure a nonempty `prompt`, `choices`, an optional `order`, boolean validation predicates and shared input behavior. Choice values are typed and unique; `1` and `"1"` differ.

`messages` accepts `required`, the wording shown when no choice is picked, as `messages = { required = "Please pick one." }`. Any other key is an error. See [`messages`](../language.md#typed-inputs-and-validation).

[Shared input behavior](../../docs/input-behavior.md) defines `when`, `default`, `disabled` and `autoSet`. Consult this kind’s schema for accepted configuration; input fields are not universal.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated in a [translation file](../language.md#translations), including `messages.<failure>`.

## Choices

These rules are shared by `radio`, [`checkbox`](checkbox.md) and [`rank`](rank.md).

`choices` is a literal list or any expression that produces a list of choices, and nothing else:

```hcl
radio "Q8" {
  prompt  = "Which of these brands did you buy most recently?"
  choices = concat(Q7.shown, [{ value = 97, label = "None of them", locked = true }])
}
```

A shared list is `brands.choices`; earlier picks are `Q1.selected`; a subset is a `for` with a condition; extra choices are added with `concat`. The order an earlier question showed its choices in is its `shown` output, so `[for c in Q1.shown : c if contains(Q1.value, c.value)]` carries picks forward in the order they were seen.

An entry of a literal list is a choice or a group:

- A **choice** is the entry with a `value`: `{ value, label }`, plus optional `locked`, `when`, `otherSpecify` and `terminate`. `exclusive` is a `checkbox` setting.
- A **group** is `{ key, label, order, locked, choices }`. `key` names the group and addresses its heading in a translation file; `label` is the heading; `choices` holds one or more choices. A group holds choices only, never another group.

A choice or group written literally inside an expression, such as the "None of them" above, takes exactly the settings a literal list takes, written the same way: `locked`, `exclusive`, `otherSpecify` and `terminate` as `true` or `false` (or the record `otherSpecify` and `terminate` allow), and `when` as a condition. The `outcome` of its `terminate` is a reference to an outcome, checked as on a literal list.

```hcl
choices = [
  {
    key     = "domestic"
    label   = "Domestic brands"
    order   = "shuffle"
    choices = [{ value = 1, label = "Acme" }, { value = 2, label = "Bolt" }]
  },
  { value = 99, label = "None of these", locked = true }
]
```

Choice values are unique across the whole list, groups included, and group keys are unique. An unknown key on a choice or group is an unknown attribute.

Per-choice settings:

| Setting         | Meaning                                                                                                                                                                                                                                                                                                                                                                      |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `locked = true` | Keeps the choice in its written position when the list is reordered. On a group, keeps the whole group in place.                                                                                                                                                                                                                                                             |
| `when`          | Shows the choice only while the condition holds. It cannot depend on the question's own answer.                                                                                                                                                                                                                                                                              |
| `otherSpecify`  | `true` or `{ prompt, required }`: a write-in that accompanies the choice. Its text is read as `selected.otherText`.                                                                                                                                                                                                                                                          |
| `terminate`     | `true`, or `{ outcome, message }` with both fields optional: picking the choice ends the survey. `outcome` names a declared outcome or a built-in one as a reference; without it the exit ends with the built-in outcome `screenOut`. `message` replaces the outcome's closing message for this exit; it is content and is translated (`choices.<value>.terminate.message`). |

`order` is one of four values; without it the list is shown in the order written:

| `order`        | The entries are shown                                                                                                |
| -------------- | -------------------------------------------------------------------------------------------------------------------- |
| `shuffle`      | In a random order chosen for each respondent.                                                                        |
| `alphabetical` | Sorted by their labels as the respondent reads them, in the language the respondent is taking the survey in.         |
| `rotate`       | In the written order, starting from an entry chosen for each respondent and wrapping around: A B C D may be C D A B. |
| `flip`         | In the written order or fully reversed, chosen for each respondent: A B C D or D C B A.                              |

`order` applies to the list it is written on: the question's `order` arranges the top-level entries and moves a group as one unit; a group's `order` arranges only its own choices. A group inherits nothing from the question. Locked entries keep their written positions at both levels and the others are arranged in the remaining positions, and choices never move between groups. A respondent sees the same order for the whole session.

There is no opt-out field on a choice question: "Don't know" or "Prefer not to say" is a choice (with `exclusive = true` on a `checkbox`).

## Outputs and dependencies

| Output      | What it is                                                                                           |
| ----------- | ---------------------------------------------------------------------------------------------------- |
| `value`     | The picked value, or null.                                                                           |
| `selected`  | The picked choice as `{ value, label, otherText }`, or null. `otherText` is the write-in, else null. |
| `choices`   | Its choices and groups in the order written, with their settings.                                    |
| `shown`     | Its choices in the order this respondent saw them, groups opened in place.                           |
| `answered`  | An answer was submitted.                                                                             |
| `presented` | The question was shown.                                                                              |

The member set is closed: any other member is an error.

## Contract details

The [complete output schema](../outputs/radio.json) describes the output shapes. `RadioAnswerSchema` checks the answer part (`value`, `selected`, `answered`, `presented`) for consistency. See the [implementation notes](../../docs/radio.md).

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#radio).
- [Complete normalized input schema](../schemas/radio.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/radio-settings.osl).
