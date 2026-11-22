# `recording` — Collect a recording

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

The respondent answers with a video or audio recording.

## Inputs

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

It also accepts `prompt`, `instructions`, `optional` and `validation` (rules written as expressions). It takes no `placeholder`, `default`, `disabled` or `autoSet`. A field this page does not list is an unknown attribute on this element.

Whether a host offers an upload beside recording, how large a file may be, the recording widget's own wording and how long recordings are kept are the host's. To play an existing video, embed a [stored file](../language.md#files) in content: `![alternative text](${file("clip.mp4").url})`.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated in a [translation file](../language.md#translations), including `messages.<failure>` and `optOut.<value>.label`.

## Outputs and dependencies

| Output       | What it is                                                                                                                   |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `value`      | The recording as `{ id, seconds }`: a reference the host resolves and the length in seconds; null when nothing was recorded. |
| `optOut`     | The value of the opt-out the respondent ticked, or null. When it is set, `value` is null.                                    |
| `transcript` | The text of the recording, where the platform transcribes it; null when there is no transcript, or none yet.                 |
| `answered`   | A recording or an opt-out was submitted.                                                                                     |
| `presented`  | The question was shown.                                                                                                      |

There is nothing to ask for a transcript: a platform that can transcribe does, and whether that is switched on is the host's configuration. Reading `transcript` is valid OSL wherever it is written, and the verifier never flags it. Whether a transcript exists while the respondent is still in the survey is a property of the platform: a target that cannot provide one in time reports it when the survey is compiled for it, naming the expression, and at run time the value is empty on a host where it is not ready yet. The language says what can be written; each platform says what it can honour.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#recording).
- [Complete normalized input schema](../schemas/recording.json) and [output schema](../outputs/recording.json). Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/recording.osl).
