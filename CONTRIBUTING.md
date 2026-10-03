# Contributing

During private incubation, contributions are limited to authorized internal work.
Before accepting external contributions, Questra must settle copyright license,
patent policy, contributor terms and any CLA/DCO choice. No inbound or outbound
license or patent grant is inferred from access to this repository or opening a PR.

Use a pull request against main. A normative language change must ship with matching
parser/schema, verification, language-service, editor-adapter, fixture/test and
documentation changes **as applicable in the same PR**. Do not make empty edits to
unaffected components. Explain why any component is unaffected in the PR checklist.

Add positive and negative conformance fixtures, exact diagnostic spans/codes,
and shared completion/hover/diagnostic golden cases for changed authoring behavior.
Exercise both adapters for affected editor behavior. `npm run spec:generate`
regenerates the field/diagnostic catalog; review its diff, then run `spec:check`.
Use the full local verification commands in README. Explain compatibility and
version implications and update CHANGELOG.md. No product-specific claims without
independent evidence; no private product imports or AI authoring knowledge.

For a resource change, follow [Adding or maintaining a resource](docs/adding-resources.md), including authored inputs and expression outputs. See [the resource/schema review](docs/resource-review.md) for known verification gaps and pending HCL decisions.
