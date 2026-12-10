# Contributing

Contributions are welcome. OSL is licensed under the [Apache License 2.0](LICENSE),
and contributions are accepted under that same license (inbound = outbound): by
submitting a contribution you agree that it is licensed under Apache-2.0, as
section 5 of the license describes. There is no contributor license agreement.
Follow the [code of conduct](CODE_OF_CONDUCT.md); report vulnerabilities as the
[security policy](SECURITY.md) describes, not in a public issue.

Use a pull request against main. A normative language change must ship with matching
parser/schema, verification, language-service, editor-adapter, fixture/test and
specification changes **as applicable in the same PR**. Do not make empty edits to
unaffected components. Explain why any component is unaffected in the PR checklist.

Add positive and negative conformance fixtures, exact diagnostic spans/codes,
and shared completion/hover/diagnostic editor cases for changed authoring behavior.
Exercise both adapters for affected editor behavior. `npm run spec:generate`
regenerates the field/diagnostic catalog; review its diff, then run `spec:check`.
Run the checks in [verification](docs/verification.md). Explain compatibility and
version implications and update CHANGELOG.md. No product-specific claims without
independent evidence. Use synthetic fixtures only, and do not name survey vendors
or their formats in code, tests, fixtures or the specification.

For a change to an element, follow [Adding or changing an element](docs/adding-resources.md).

## OSL snippets

Every fenced OSL block in `README.md`, `CONTRIBUTING.md`, `spec/` and `docs/` is
checked by `tests/markdown-snippets.test.mjs`. The info string after the opening
fence says what the block is:

| Info string          | The block is                                         | The test checks                                                  |
| -------------------- | ---------------------------------------------------- | ---------------------------------------------------------------- |
| `hcl` (or `osl`)     | A complete survey                                    | It is made of elements and verifies with no error                |
| `hcl fragment`       | An excerpt that uses names it does not declare       | It is valid HCL syntax                                           |
| `hcl invalid <code>` | A survey that is wrong on purpose, to show the error | It has at least one error, one of them with that diagnostic code |

Prefer a complete survey: declare what an example reads, so it is checked in
full. `<code>` is a diagnostic code from [diagnostics](spec/diagnostics.md),
such as `low` or `unknown-attribute`.

[Writing OSL](spec/authoring.md) is stricter, because readers copy its
examples: each is a complete survey (`hcl`) that verifies with no diagnostic
at all, warnings included. `tests/authoring.test.mjs` checks it.
