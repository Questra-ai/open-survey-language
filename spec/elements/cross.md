# `cross` — Declare a conjoint design

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Declares tasks composed of attribute-level product profiles.

## Inputs

Declare dimensions, typed attributes and either generation settings or an imported design file.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

`assigned` has shape `[tasksPerVersion][conceptsPerTask]`. A forEach consumes tasks and a conjointPick consumes each task’s profiles. Design construction and respondent version assignment require a separate execution implementation.

## Contract details

`cross` declares choice-based conjoint designs. `conceptsPerTask >= 1`,
`tasksPerVersion >= 1` and `versions` in 1–999 determine the design dimensions.
There must be at least two attributes, each with at least two typed levels. Attribute
labels, level randomization and overlap preferences belong to the attribute schema.
Generated designs select balancedOverlap (default), completeEnumeration, shortcut
or random. Fielding versionAssignment is independently leastFill (default) or quota.

Generation supports prohibited attribute-value combinations, partial profiles with
attributesShown/alwaysShow, fixed holdout concepts, and alternative-specific rules
mapping a primary attribute's levels to visible attributes. Refinements validate
references, levels, counts, primary-before-dependent ordering and incompatible
combinations. Each prohibit is a nonempty sparse attribute-to-level map; matching all entries
forbids a concept, and multiple prohibits compose disjunctively. Holdouts are authored as `holdout`
blocks and normalized to the `holdouts` array.

Import mode sets `designFile = file("design.csv")`: a [stored file](../language.md#files)
named by a `file("name")` call with a fixed name (no `${...}` slots). The
normalized resource stores the name. Dimensions remain explicitly authored.
Imported designs exclude generation strategy, prohibits, partial profiles,
holdouts and alternative-specific rules; they are not silently treated as
generated designs. The host reads the file and validates its type and contents;
this language tool validates the name and the declared contract, not the file's
format or statistical quality.

`cross.assigned` has shape `[tasksPerVersion][conceptsPerTask]`. A `forEach` consumes
tasks and a `conjointPick` consumes each task's profiles. The language and verifier
cover design declaration and consumption; constructing statistical designs and
assigning versions across respondents require a separate execution implementation.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#cross).
- [Complete normalized input schema](../schemas/cross.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/cross.osl).
