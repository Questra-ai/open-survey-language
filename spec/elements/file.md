# `file` — Reference a data or download file

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Declares a named asset for downloads, lookup tables or imported designs.

## Inputs

`source` identifies the asset and `mimeType` declares a generic file MIME type. A source may be pending. Optional `alt`, dimensions and duration describe the asset; applicability and validation follow the asset schema.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

`source`, `alt`, `mimeType`, `width`, `height` and `durationMs` are asset members. Pipe them into content or use the named asset where another element expects a file reference. These members describe an asset, not a respondent answer.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#file).
- [Complete normalized input schema](../schemas/file.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
