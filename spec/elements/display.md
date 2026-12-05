# `display` — Show content

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Shows content without asking anything.

## Fields

`content` is required: [Markdown](../language.md#content-markup) with `${…}`
slots. It is distinct from a question's `prompt` because it asks nothing.
`when` shows it only while it holds; nested in a [`page`](page.md) it is shown
with that page's other elements, and written alone it is a page of its own. An
image, a video or an audio clip is shown by embedding a
[file](../language.md#files) in the content.

```hcl
text "name" {
  prompt   = "What should we call you?"
  optional = true
}

display "thanks" {
  content = "Thank you, **${name.value}**.\n\n![Our team](${file("team.jpg").url})"
  when    = name.answered
}
```

Like every element, it accepts [`annotations`](../language.md#annotations).
`content` is translated in a [translation file](../language.md#translations).

## Outputs

| Output           | What it is                                                                                                                          |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `presented`      | The content was shown.                                                                                                              |
| `elapsedSeconds` | Seconds spent on the screen showing this element from render to submission across visits; null when not presented or not submitted. |

## Reference

- [Fields, outputs and mapping](../fields.md#display), the
  [normalized schema](../schemas/display.json) and the
  [output schema](../outputs/display.json).
- [recording.osl](../../examples/recording.osl).
