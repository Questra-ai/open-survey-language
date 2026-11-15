# `metadata` — Describe the study

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Declares study-wide context in an anonymous `metadata { ... }` block.

## Inputs

`name`, `locale` and optional `totalRespondents` describe the study. The respondent goal is required when quota constraints use percentages. The authored study name is distinct from a resource identifier.

`locale` is the source locale: the language the element fields are authored in. Optional `locales` lists the target locales the survey is translated into (`locales = ["fr", "de"]`); it must not contain the source locale or repeat a tag. See [translations](../../docs/translations.md).

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

No respondent answer or declared expression output. Metadata supplies context for other language rules.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#metadata).
- [Complete normalized input schema](../schemas/metadata.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
