# `videoResponse` — Collect a recording

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Declares a respondent video or audio recording input.

## Inputs

Configure `prompt` and `recording` constraints such as duration; shared input behavior applies. To play an existing video, embed a [stored file](../language.md#files) in content: `![alternative text](${file("clip.mp4")})`.

[Shared input behavior](../../docs/input-behavior.md) defines `when`, `default`, `disabled`, `autoSet` and presentation tags. Consult this kind’s schema for accepted configuration; input fields are not universal.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

`value` represents a consumer-specific recording handle (currently inferred as `any`, with no universal URI/object schema); `answered` and `presented` expose state. Capture, upload and storage require a host implementation.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#videoresponse).
- [Complete normalized input schema](../schemas/videoResponse.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
