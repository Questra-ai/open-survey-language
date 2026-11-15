# Dynamic input and output contracts

Resource modules own their input schemas, HCL mapping, output capabilities and
produced types. Shared code visits dynamic fields, resolves references and checks
known type conflicts. None of this evaluates a respondent's answers, creates a
design, fetches external files or executes user functions.

## Declare a field once

Use `ContentSchema` for templated content and `expressionField(resultSchema, options)`
for an expression. Their metadata is attached through a private Zod metadata registry backed by a WeakMap;
it is not inserted into normalized JSON or exported JSON Schema. Optional/default
wrappers, refinements, descriptive clones, arrays and union branches retain the contract. A literal string
field is not automatically an expression.

```ts
const exampleFields = {
  prompt: ContentSchema,
  when: expressionField("boolean").optional(),
  limit: z.union([z.number(), expressionField("number")]),
  rows: expressionField(
    z
      .array(
        z.object({
          sku: z.string().min(1),
          position: z.object({ x: z.number().nonnegative(), y: z.number() }),
          tags: z.array(z.string()).optional(),
        }),
      )
      .min(1),
  ),
};
```

`ExpressionSchema` remains an expression accepting an unresolved result (`any`).
Use it when the receiving field genuinely permits arbitrary values, such as
least-fill covariates. Prefer a concrete expected type whenever the field has one.
`expressionField("resourceValue")` derives the expected type from the containing
resource; compute expressions, receive defaults and autoSet values use it.

`INPUT_FIELDS`, ChoiceSourceSchema, ConstraintSchema and other shared schema
fragments carry these declarations. Adding a dynamic leaf through those helpers
makes it participate automatically: contributors do not add a second manual
reference-check call to the verifier. The generated
[dynamic inventory](../spec/dynamic-fields.json) enumerates every registered kind's
contracts. `spec:check` catches stale inventory; registry tests require every
value-producing resource to supply an output contract.

Zod is the structural schema system: primitives, arrays, objects, records, unions,
nullability and constraints need no new OpenAPI dependency. `schemaValueType`
projects ordinary schemas into conservative expression types. Literal results
are checked against their complete Zod schema, including bounds and string
constraints. References and computed results receive structural checks; this
compiler does not prove their runtime bounds or evaluate them. Unknown/unsupported
schema projections remain unknown rather than inventing a type.

Field-local names use optional `bindings: { names, type, parameter }` metadata.
The type can be a structural type or a callback using the parent/root and generic
resolution context. No special `choice` scope or path-name heuristic exists in the
visitor. Optional survey helpers in `shared/choice-bindings.ts` and
`shared/answer-types.ts` compose these primitives for existing choice sources;
new domains do not need either helper. See the executable non-choice tests in
`shared/structural-contracts.test.ts` and [points example](../examples/points-contract.osl).

## Declare what the resource produces

`exposes` and `outputs` describe member availability/cardinality. `outputType`
resolves a member's value type from the concrete resource. It receives a domain-neutral context
for resolving resources and inferring source expressions. These are
separate facts: an accepted member with unresolved type is not a proof that its
runtime shape is known.

The small `ValueType` model supports primitives, arrays, records, objects and
unions. OneOf derives its answer's primitive types from choice values; selected
choices retain their record fields. Multiple selection returns arrays. Matrix and
card-sort answers use records; sample/cross assignments retain their round/task
and item/profile array dimensions. Literal/comprehension expressions and typed
function results propagate their types. Cycles and genuinely unresolved runtime
values return `any`, displayed as `unknown` by editors.

Input answers include a nullable unanswered possibility in static analysis.
This describes possible values; it does not change a consumer's serialization or
require a particular runtime sentinel. A compatible nullable answer is accepted
by a receiving value contract, deferring answer availability to runtime. A literal
`null` does not satisfy a non-null contract. Non-null union branches must each be
compatible: `number | string` cannot silently satisfy a numeric field. Unknown
values stay permissive and still receive reference/scope checks.

Known conflicts now produce low-confidence verifier findings (errors in the
editor), for example a boolean answer assigned to a numeric compute, a numeric
choice list where Choice records are required, or a number used as a predicate.
Function arguments, declared/inferred locals, assignments and returns use the same
type operations. This is deliberately conservative analysis, not a complete
proof of every operator, method or respondent-dependent domain invariant.

## Scope and specialized rules

[resources/scopes.ts](../packages/osl-core/src/resources/scopes.ts) is shared by
verification and editor services. Global resources permit forward references;
groups share their enclosing scope. Loop bodies are lexical, with the existing
sequential visibility of body siblings, iterator names and loop counters. From
outside, `Loop.Body` lifts body bindings to per-iteration arrays. A constraint can
refer to its own input name. Choice visibility still has a separate domain rule
against depending on the parent answer. General Q-code case recovery remains;
termination syntax and lookup policy remain unchanged in this prerequisite.

The visitor stops at nested resource boundaries: composition rules enter each
child with its own scope. FunctionResourceSchema explicitly declares the
`resource.verify` specialized hook because ordered statement bindings, branches,
loops and returns require flow-aware verification. The hook is tested and its
existence is checked by the registry inventory. Other resource hooks retain
actual domain rules (choice visibility, group restrictions, design constraints),
not duplicate common input-field visitation.

Both editors use the same core analysis for diagnostics and the same scope/output
contracts for completion and hover. Synchronous provider APIs reuse a bounded
cache of exact-source analyzed documents. While analysis is pending or parsing is
incomplete, source scanning supplies scope suggestions without inventing result
types. Nested object/iterator properties and loop body members use inferred types.
Function-local symbol completion and fully semantic find-all-references are not
provided: general references still locate lexical word occurrences, filtered by
resource scope. Function diagnostics use the specialized core hook. This is a
single-document service, not a multi-file compiler.

## Evidence and explicit unknowns

`shared/dynamic-fields.test.ts` covers wrapper/union traversal, absent optional
objects, metadata serialization and all 29 registry entries. The dynamic verifier
tests mutate every instantiated dynamic leaf across all eight synthetic examples
to an unknown reference, then replace typed expressions with incompatible values.
Focused cases cover optional choice text, constraints, implicit filter parameters,
nullable/mixed answers, dynamic choices, function statements and composed scopes.
The shared editor tests and native/browser golden verify output typing and precise
diagnostics; the [oneOf recipe](oneof-contribution.md) uses actual registered code.

Imported cross tuple contents, recording handles, arbitrary external data, some
built-in/method results and dependent legacy member applicability remain unknown.
Cross task/profile dimensions and recording member capabilities are known, but
this repository does not invent consumer-specific payloads. Unknown generic member
names and legacy `selected`/`entryTrace` applicability retain prior permissiveness.
Use runtime validation in consumers; tightening those remaining compatibility
rules is a distinct language decision, not an accidental consequence of inference.
