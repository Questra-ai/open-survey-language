# Verification

The same checks run locally and in CI (`.github/workflows/verify.yml`, on Linux).
CI at the exact pushed commit is the acceptance gate.

| Command                                     | What it checks                                                                                                                                                           |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run check`                             | TypeScript types across all packages                                                                                                                                     |
| `npm run lint`                              | Formatting                                                                                                                                                               |
| `npm test`                                  | Full build, then the unit tests and the repository conformance, contract, package-surface and translation tests                                                          |
| `npm run spec:check`                        | Generated schemas and catalogs in `spec/` match the source                                                                                                               |
| `npm run test:browser`                      | Real Monaco with the Go/WASM parser in Chromium: completion, hover, the same diagnostics as Node, the examples and the shared editor goldens                             |
| `npm run test:vscode`                       | The extension from source in a real VS Code: `.osl` association, the full resource vocabulary, edit and repair, shared golden ranges and the verified definition command |
| `npm run package:vsix`, `npm run test:vsix` | Builds the VSIX and runs the same VS Code checks from an extracted copy outside the repository                                                                           |

The build also fails if the browser bundle imports VS Code, the Node HCL loader
or a Node built-in. The browser uses the same pinned parser WASM as Node. Local
runs write reports, a screenshot and the VSIX to the ignored `artifacts/` folder.

Passing tests characterize the implemented contract; they are not a per-field,
per-output coverage matrix for every resource kind.

## Scope and limitations

This is a language and tooling repository. It does not execute a respondent
survey, assign quotas across respondents, fetch imported design matrices or run
a statistical design engine. Static verification is conservative, not an
exhaustive proof of runtime behavior. Dynamic values still need runtime checks
in consuming implementations.

- Calling `compileHcl` and `verifyProgram` directly runs fewer authoring checks
  than the language service; for example, unknown attributes are reported by
  the service's structural diagnostics.
- The shared service is a library, not an LSP server. Parsing is whole-document;
  browser WASM runs on the main thread with one parser per page. Large documents
  may benefit from a future worker or incremental service.
- Browser integration is verified on Chromium only.
- Editor navigation is lexical within one document, not a multi-file project
  symbol index.
