# Verification

This page is for contributors: how the repository is checked, and how the
verifier is put together.

## Checks

The same checks run locally and in CI (`.github/workflows/verify.yml`, on
Linux). CI at the exact pushed commit is the acceptance gate, and a release
needs all of them.

| Command                                     | What it checks                                                                                                                                                         |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`                             | TypeScript types across all packages                                                                                                                                   |
| `npm run lint`                              | Formatting                                                                                                                                                             |
| `npm test`                                  | Full build, then the unit tests and the repository tests: conformance, member contracts, editor cases, package surface, translations and every OSL snippet in the docs |
| `npm run spec:check`                        | The generated schemas and catalogs in `spec/` match the source                                                                                                         |
| `npm run resources:check`                   | `resources/catalog.generated.ts` matches the resource modules                                                                                                          |
| `npm run test:browser`                      | Real Monaco with the Go/WASM parser in Chromium: completion, hover, the same diagnostics as Node, the examples and the editor cases                                    |
| `npm run test:vscode`                       | The extension from source in a real VS Code: `.osl` association, every element, edit and repair, the editor case ranges and the verified-definition command            |
| `npm run package:vsix`, `npm run test:vsix` | Builds the VSIX and runs the same VS Code checks from an extracted copy outside the repository                                                                         |

The build also fails if the browser bundle imports VS Code, the Node HCL
loader or a Node built-in. The browser uses the same pinned parser WASM as
Node. Local runs write reports, a screenshot and the VSIX to the ignored
`artifacts/` folder.

## How a survey is checked

1. **Parse.** The pinned HCL parser (`@cdktf/hcl2json`, WASM) turns the source
   into a tree; a syntax error is a `parse` diagnostic.
2. **Structure.** The language service's structural pass
   (`packages/osl-language-service/src/structural-diagnostics.ts`) reports
   unknown elements, unknown attributes and attributes written outside any
   element, with their ranges. The attributes a kind accepts are derived from
   its schema (`hclAttributesForKind`).
3. **Map.** `compileHcl` (`packages/osl-core/src/parse-hcl/`) scans the source
   for block order, then calls each kind's `fromHcl` to build the normalized
   survey. A mapping error is a `parse` diagnostic. Invalid source is reported,
   never rewritten.
4. **Schema.** `ProgramSchema` validates the normalized survey; a failure is a
   `schema` diagnostic.
5. **Verify.** `verifyProgram` (`packages/osl-core/src/verifier/`) builds the
   scopes, walks every element with its kind's `verify` rule, checks every
   expression and content field found by the dynamic-field walk (references,
   members, function calls, types, loop indexes, pipes and markup), file
   references, reachability, and the translation files it is given. Each
   finding has a confidence level and the path of the element or field it is
   about.
6. **Locate.** The language service maps each path back to a source range
   (`parse-hcl/source-path.ts`) and turns the levels into editor severities:
   `low` is an error and `medium` a warning, as the
   [diagnostics](../spec/diagnostics.md) page lists.

The CLI and both editors run the whole sequence through the language service.
Calling `compileHcl` and `verifyProgram` directly skips the structural pass, so
an unknown attribute is not reported, and reports an undeclared identifier as
`medium` unless `undeclaredIdentifierLevel` says otherwise.

## Pure helpers for hosts

These exports check data against an element's contract without running a
survey. They do not evaluate expressions, render content or store anything.

| Export                                               | What it checks                                                                                                                        |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `RadioAnswerSchema`                                  | A `radio`'s `value`, `selected`, `answered` and `presented` agree with each other                                                     |
| `CheckboxAnswerSchema`, `checkboxAnswerSchemaFor`    | The same for a `checkbox`; given the element and its resolved visible choices, also counts, membership, exclusivity and write-in text |
| `otherSpecifyRequired`                               | Whether picking a choice requires write-in text: true for an `otherSpecify` choice unless it is written `{ required = false }`        |
| `choiceListOutputs`, `ChoiceListOutputsSchema`       | A detached copy of a `choiceList`'s `choices` output                                                                                  |
| `customOutputsJsonSchema`                            | One JSON Schema for what a `custom` component returns                                                                                 |
| `initializeInputDefault`                             | The once-only application of a `default` to a question's draft state                                                                  |
| `referencedFiles`                                    | Every file a survey names, with where it is named                                                                                     |
| `createTranslationIndex` and the translation helpers | See [translations](translations.md)                                                                                                   |

## Limits

This repository holds the language and its tooling. It does not run surveys,
count quotas, read design files or build statistical designs, and static
verification is conservative rather than a proof of run-time behaviour: a host
still checks dynamic values when the survey runs.

- The language service is a library, not an LSP server. Parsing is
  whole-document, and the browser parser runs on the main thread with one
  parser per page unless an application moves it into a worker.
- Browser integration is tested on Chromium only.
- Navigation (definition, references) works within one document.
