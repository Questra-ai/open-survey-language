# `textHighlight` — Mark a passage

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

The respondent marks units of a passage with pens, for example what they like in green and what they dislike in red.

## Fields

```hcl
textHighlight "Q20" {
  prompt = "Highlight what you like in green and what you dislike in red."

  text = <<EOT
[Our new cleaner](#cleaner) removes [tough stains](#stains) in [one wipe](#wipe) [results may vary].
EOT

  markers = [
    { value = "like",    label = "Like",    color = "#39B54A" },
    { value = "dislike", label = "Dislike", color = "#E5484D" }
  ]

  min = 1
}
```

`text` is required. It is content, so it is Markdown and may pipe values, but it is its own kind of field, a **highlight passage**: every unit a respondent can mark is written as a Markdown link whose target is `#key`, as in `[tough stains](#stains)`. The link target is the unit's key. Everything outside a unit is shown but cannot be marked. The survey fixes the units; a host never splits the text itself.

- Square brackets are only a link when a parenthesised target follows, so real brackets (`[results may vary]`) need no escaping.
- A link whose target is not `#…` is an ordinary link to a page, and an image is an ordinary image. A unit may hold an image: `[![Pack shot](${file("pack.png").url})](#pack)`.
- A key is a name of letters, digits and underscores that starts with a letter. Every unit has one, and keys are unique.
- A passage has at least two units, and a unit cannot hold another unit.

Each of these is an error. Because the same syntax is a hyperlink in ordinary Markdown, a tool that turns a survey into something a host renders reads the units out of the passage, as plain segments and keyed units, rather than passing the markup on.

`markers` is required: the pens, each `{ value, label }` with unique values, an optional `color` and an optional `when` that offers the pen only while it holds. `color` is a hex value, `#RRGGBB`. When it is given the host must use it, because wording such as "highlight what you like in green" is only true if the pen is green; when it is left out the host chooses.

`min` and `max` count the units marked. `min` is a positive integer, defaulting to 1, and must not exceed `max` or the number of units. Only `optional = true` lets a respondent continue with nothing marked.

It accepts `prompt`, `instructions`, `optional`, `validation`, `confirmation` and `messages`, with the keys `required` and `range`. A field this page does not list is an unknown attribute on this element.

Like every element, it accepts [`annotations`](../language.md#annotations). Its human-readable fields are translated in a [translation file](../language.md#translations): `prompt`, `instructions`, `text`, `markers.<value>.label` and `messages.<failure>`. A translator keeps the link syntax and may move a unit or change its wording, but a translation of `text` must keep the same unit keys as the source; a missing or an extra key is an error that names the unit.

## Outputs

`prompt` returns the [last wording shown](../language.md#presented-wording), or null if never shown.

| Output           | What it is                                                                                                                                                        |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `value`          | Each unit's key mapped to the value of the marker applied to it, or null for an unmarked unit, as in `Q20.value.stains`; null when the question was not answered. |
| `answered`       | An answer was submitted.                                                                                                                                          |
| `presented`      | The question was shown.                                                                                                                                           |
| `elapsedSeconds` | Seconds spent on the screen showing this element from render to submission across visits; null when not presented or not submitted.                               |

Keys survive edits and translations, so answers line up across both. Reading a unit the passage does not have is an error.

## Reference

- [Fields, outputs and mapping](../fields.md#texthighlight).
- [Normalized schema](../schemas/textHighlight.json) and [output schema](../outputs/textHighlight.json).
- [Example](../../examples/research.osl).
