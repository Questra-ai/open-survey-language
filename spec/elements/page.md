# `page` — Declare a page

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Names a page so elements can refer to its identity and shared timing.

## Inputs

Optional `after = other.id` declares a static ordering prerequisite; `tags` carries presentation preferences. Pages must be top-level declarations. Membership is explicit through `page = name.id` on supporting elements, including nested ones.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

`id` is the stable declared name. `telemetry.elapsedSeconds` is `number | null`: null before a visit, then server-inferred turnaround time until an accepted advancing response. It includes network delay and time away, and is not proof of attention.

## Contract details

See the full [page identity, membership, ordering and timing contract](../../docs/pages.md), including visit lifecycle and normalized references.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#page).
- [Complete normalized input schema](../schemas/page.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/declared-pages.osl).
