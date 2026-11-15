# `function` — Declare a typed callable

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Provides named callable logic with typed parameters and a statement body. Use it only for logic that declarative elements and expressions cannot express.

## Inputs

Declare typed `param` blocks, `returns` and statements. Callables use the same expression verification as other language expressions.

Like every element, it accepts opaque [`annotations`](../language.md#annotations), which never change values, validation or logic. Its human-readable fields can be translated with inline [`translations`](../language.md#translations) or a translation file.

## Outputs and dependencies

Call the function by name; the result follows its declared return type. Functions do not expose an ordinary respondent answer member.

## Contract details

Custom `function` resources declare typed parameters and return types with imperative
HCL statements: `param`, `local`, `set`, `if`/`elseif`/`else`, `for`, `while`,
`try`/`catch`, `raise`, nested `function`, `break`, `continue` and `call` blocks,
plus a `return = expression` attribute. Function value types are string, number,
integer, boolean, null, any and void (where allowed); arrays require an explicit
recursive `items` type. Root functions may contain one level of nested helpers;
deeper nesting is rejected. Their statement union and validation are in the function schema;
function calls participate in expression verification. This repository includes the
language contract, not a general-purpose JavaScript runtime.

## Reference and example

- [Authored fields, output-member applicability and canonical mapping](../fields.md#function).
- [Complete normalized input schema](../schemas/function.json), including nested fields, defaults and bounds. Mapping and semantic refinements remain part of the contract.
- [Complete synthetic example](../../examples/all-resources.osl).
