# Adding or maintaining a resource

For the consolidated workflow, start with [resource contracts](resource-contracts.md).
The legacy notes below describe unmigrated resources.

Start in `packages/osl-core/src/resources/<kind>.ts`. A resource has both authored
inputs and exposed outputs; adding only a Zod schema is insufficient.

1. Define the normalized schema and exported TypeScript type. Reuse `INPUT_FIELDS`
   and `RESOURCE_TAG_FIELDS` where their semantics apply. Keep specialized answer
   schemas (matrix, card sort, research designs) separate. State required fields,
   defaults, null/sentinel behavior and output shape in the resource/member docs.
2. Define a `ResourceKindSpec`: schema, description, authoring shape, `fromHcl`,
   optional `verify`, and common `exposes` capabilities. For respondent input
   bindings set `inputBinding: true` and call `verifyInputResourceCommon`; then
   perform resource-specific checks. Use the public `InputResource` type instead
   of creating another private kind list.
3. Put specialized output facts in `outputs`, for example matrix's
   `rows: { available: true, array: true }`. `array: false` means known non-array;
   omission means unknown. Keep `value`, `presented`, `answered` in `exposes`.
   For a new member name add its description, property/method shape, example and
   applicability policy to `expressions/members.ts`, using `outputAvailable` and
   `outputArray`. Reusing a member name requires reviewing every existing kind.
   Do not silently turn unknown applicability into rejection. Output metadata
   describes verifier knowledge, not a full runtime type; dependent answer shapes
   still need targeted checks and documentation.
4. Specify only HCL differences in `hclAttributes: { add, omit }`; ordinary fields
   derive from the schema. Implement actual block/attribute parsing in `fromHcl`.
   A completion entry does not make a new syntax legal. Inspect
   `parse-hcl/assemble.ts`, shared mappers, structural diagnostics, source-path
   mapping and `serialize-hcl.ts` for any nonstandard authoring form.
5. Import and register the spec once in `resources/manifest.ts`; `Resource` and
   `InputResource` derive from the typed manifest. Mark deliberate public declarations
   with `@public` and run `resources:generate`.
   The runtime schema union now derives from the registry, including recursive
   group/forEach bodies. There is no separate runtime schema list to update.
   Review semantic families that are intentionally separate: goto target kinds,
   media references, reachability, hidden ordering, choice expansion, synthesis
   and loop lifting. Do not add a resource to those families by similarity alone.
6. Add a synthetic valid instance to `examples/all-resources.osl`; add focused
   parser/schema/verification cases for required/type errors, default behavior,
   wrong references, each meaningful output shape and nested scope. Check
   HCL → IR → HCL → IR stability. If changing authoring behavior, add exact code,
   severity and range goldens, completion/hover/definition/reference checks.
7. Run `npm test`. `tests/resource-contracts.test.mjs` checks every registered
   schema against the fixture, input coverage, output catalog registration and
   every named kind's member editor behavior. Its `resource-members-0.2.json`
   baseline freezes the pre-review contract (`null` = unknown). Extend deliberately
   for a new kind/member; do not regenerate blindly to make failures disappear.
   Update the explicit 30-kind inventory assertions and docs when adding a kind.
8. Run `npm run spec:generate`, review generated schema and input/output catalogs,
   then `npm run check`, `npm run lint`, `npm run spec:check`, `npm run test:browser`,
   `npm run test:vscode`, `npm run package:vsix`, and `npm run test:vsix`. `npm test`
   includes the full build. Require CI on the pushed exact commit. Adapters should
   remain unchanged unless host API translation is affected.

The existing test count is not a coverage matrix. In particular, known gaps in
constraint visiting, dependent output typing and symbol scope are recorded in
[the review](resource-review.md); adding a new input must account for those gaps
rather than assume shared helpers check every expression-bearing field.

## Shared structural contracts

Declare dynamic expectations with expressionField(resultSchema) and templated
strings with ContentSchema; shared traversal validates those leaves. Each
value-producing resource owns its outputType callback, using generic structural
objects/arrays/unions and optional survey helpers. See [dynamic contracts](dynamic-contracts.md)
and the [tested oneOf recipe](oneof-contribution.md). This prerequisite does not
change termination syntax, reason defaults or lookup policy.
