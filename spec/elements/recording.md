# `recording` — Collect a recording

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

The respondent answers with a video or audio recording.

## Fields

```hcl
recording "Q22" {
  prompt     = "Tell us in your own words what you think of the new packaging."
  audioOnly  = false
  minSeconds = 10
  maxSeconds = 90
  optOut     = [{ value = "tech", label = "I'm having issues recording a video" }]
}
```

`audioOnly = true` records sound only. `minSeconds` (a non-negative integer) and `maxSeconds` (a positive integer) bound the recording's length; `minSeconds` must not exceed `maxSeconds`. `optOut` is a list of opt-out boxes, as on the [typed inputs](../language.md#typed-inputs-and-validation): ticking one clears the answer and satisfies a required question, and its value is stored in the `optOut` output. `messages` accepts `required` and `range`.

It also accepts `prompt`, `instructions`, `optional`, `validation` and `confirmation`. It takes no `placeholder`, `default`, `disabled` or `autoSet`. A field this page does not list is an unknown attribute on this element.

Whether a host offers an upload beside recording, how large a file may be, the recording widget's own wording and how long recordings are kept are the host's. To play an existing video, embed a [stored file](../language.md#files) in content: `![alternative text](${file("clip.mp4").url})`.

Like every element, it accepts [`annotations`](../language.md#annotations). Its human-readable fields are translated in a [translation file](../language.md#translations), among them `messages.<failure>` and `optOut.<value>.label`.

## Outputs

`prompt` returns the [last wording shown](../language.md#presented-wording), or null if never shown.

| Output           | What it is                                                                                                                          |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `value`          | The recording as `{ id, seconds }`: a reference the host resolves and the length in seconds; null when nothing was recorded.        |
| `optOut`         | The value of the opt-out the respondent ticked, or null. When it is set, `value` is null.                                           |
| `transcript`     | The text of the recording, where the platform transcribes it; null when there is no transcript, or none yet.                        |
| `answered`       | A recording or an opt-out was submitted.                                                                                            |
| `presented`      | The question was shown.                                                                                                             |
| `elapsedSeconds` | Seconds spent on the screen showing this element from render to submission across visits; null when not presented or not submitted. |

There is nothing to ask for a transcript: a platform that can transcribe does, and whether that is switched on is the host's configuration. Reading `transcript` is valid OSL wherever it is written, and the verifier never flags it. Whether a transcript exists while the respondent is still in the survey is a property of the platform: a target that cannot provide one in time reports it when the survey is compiled for it, naming the expression, and at run time the value is empty on a host where it is not ready yet. The language says what can be written; each platform says what it can honour.

## Reference

- [Fields, outputs and mapping](../fields.md#recording).
- [Normalized schema](../schemas/recording.json) and [output schema](../outputs/recording.json).
- [Example](../../examples/recording.osl).
