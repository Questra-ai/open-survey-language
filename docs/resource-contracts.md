# Contributing a resource contract

Keep core semantics in osl-core, authoring in the host-neutral language service,
and host API translation in the adapters. Resource changes do not require empty
edits to every package.

## Add a property

Start in the owning resource module. Define inputs using ordinary Zod structural
schemas (objects, arrays, strings, numbers, booleans, nullability and constraints).
Infer the TypeScript input type with `z.infer<typeof ResourceSchema>` unless a
recursive boundary needs an explicit interface. Decode the field in `fromHcl`;
a schema alone cannot preserve an authored value omitted by a mapper.

Use `ContentSchema` for template strings, `DisplayTextSchema` for plain
human-readable strings without piping, and `expressionField(resultSchema)` for
expressions. Content and display-text fields are translatable automatically; see
[translations](translations.md). Shared dynamic traversal resolves references and checks known result
types automatically; do not add another per-field reference walk. Field-local
bindings belong in expression metadata. Literal result checking includes schema
refinements; unknown runtime results cannot prove bounds, uniqueness or membership.

For output properties, migrated resources use `defineResource` with a `members`
map. Each member owns its schema, description, example and optional dependent
`type(resource, context)` callback. Presence declares availability; array facts and
ordinary types derive from the schema. `outputSchema(members)` builds the consumer
snapshot schema. Apply cross-field consistency refinements to that object rather
than duplicating its fields. `outputPolicy: "closed"` rejects absent outputs;
`"legacy"` preserves unresolved historical member policy. Do not change that policy
without an explicit compatibility decision.

```ts
const members = {
  records: {
    schema: z.array(z.object({ sku: z.string(), quantity: z.number() })),
    description: "Unevaluated inventory records.",
    example: "Inventory.records",
  },
};
```

No member catalog, editor adapter, verifier switch or manual array flag is needed.
The structural engine does not give inventory records special domain behavior.
A dependent callback may refine the declared shape but must remain compatible with
its schema and supply a declared-type fallback when concrete inputs are unknown.

Add independently asserted positive/negative schema, parser, semantic and roundtrip
cases. Add or update one JSON case in `fixtures/resource-output-goldens/`; the same
case is discovered by repository, browser, source VS Code and packaged VSIX tests.
Keep exact diagnostic expectations and compatibility deltas independently authored.
Update resource prose/changelog for changed semantics; generated tables are not a
substitute for lifecycle or compatibility decisions.

## Add a resource

1. Add a resource module with schema, inferred input type, `defineResource`, members,
   mapper and only the semantic hooks that cannot be structural validation.
2. Import/register the kind once in `resources/manifest.ts`. The resource union
   derives from its schema; the input union derives from literal `inputBinding: true`.
   Recursive composition retains explicit type boundaries and late schema wiring.
3. Mark intentional public declarations `/** @public */` immediately before their
   exported statement. Run `npm run resources:generate`. The generated catalog
   exports only marked declarations and derives resource source links from the
   manifest imports. Existing unmarked legacy exports stay stable in the old barrel.
4. Ordinary HCL attributes use shared serialization. For special surface forms,
   provide `toHcl(resource, context)` beside `fromHcl`; use context.attribute,
   context.expression and context.block instead of implementing quoting/indentation.
   Existing composition/function codecs remain separate until deliberately migrated.
5. Add an all-resources example, focused semantic tests, a shared editor golden,
   deliberate frozen inventory/member expectations and normative prose. Review
   goto/media/scope/loop participation only when applicable. New grammar needs
   parser/source-range/structural-diagnostic coverage; a schema is not a grammar.
6. Run resources:generate, build, spec:generate, check, lint, test, spec:check,
   test:browser, test:vscode, package:vsix and test:vsix. Require exact-head CI.

## Migration boundaries

The first migration targets choiceList and oneOf in their independent semantic
PRs. The shared prerequisite preserves the main resource contracts. A compatibility
view bridges legacy output metadata; no mass resource move or hidden behavior
change is needed. `resourceMembers(kind)` is the common resource-aware view used
by verification, completion, hovers and generated resource documentation.

Flat modules and optional adjacent answer/test files remain useful. The manifest
is the contributor entrypoint; fixture discovery removes runner edits. Colocation
alone is not a reduction in sources of truth. Old exports remain explicit until
that resource is migrated; this avoids accidentally publishing internal helpers.
Generated nested JSON Schemas still contain transitive changes: reference bundling
is deferred because downstream standalone-schema compatibility is not established.
Private AI knowledge, commercial tests, runtime execution and native termination
migration are outside this refactor.
