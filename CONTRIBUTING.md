# Contributing

Contributions are welcome. OSL is licensed under the [Apache License 2.0](LICENSE),
and contributions are accepted under that same license (inbound = outbound): by
submitting a contribution you agree that it is licensed under Apache-2.0, as
section 5 of the license describes. There is no contributor license agreement.
Follow the [code of conduct](CODE_OF_CONDUCT.md); report vulnerabilities as the
[security policy](SECURITY.md) describes, not in a public issue.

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
independent evidence. Use synthetic fixtures only, and do not name survey vendors
or their formats in code, tests, fixtures or the specification.

For a resource change, follow [Adding or maintaining a resource](docs/adding-resources.md), including authored inputs and expression outputs.
