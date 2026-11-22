# `display` — Display content

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Displays content without collecting an answer.

## Inputs

`content` is [Markdown](../language.md#content-markup) with `${...}` piping; it is distinct from a question's `prompt` because it asks nothing. Optional `when` controls whether it is shown; nesting it in a [`page`](page.md) shows it with that page's other elements. An image or video is shown by placing the file in the content.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated in a [translation file](../language.md#translations).

## Outputs and dependencies

`presented` is true when the display was shown. There is no answer value. Content checking validates references and the markup rule, not HTML sanitization.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#display).
- [Complete normalized input schema](../schemas/display.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
