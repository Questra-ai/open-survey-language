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
   references, reachability, the conditions the routing before them decides
   (below), and the translation files it is given. Each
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

## Conditions the routing decides

`checkNarrowing` (`packages/osl-core/src/verifier/narrowing.ts`) reports a
condition that is true, or false, for everyone who reaches it, given the
routing before it: `condition-always-true` and `condition-always-false`,
`medium` findings with their own code, located at the condition. The
[language rules](../spec/language.md#conditions-the-routing-decides) say what
counts; this is how it is worked out.

- **Facts.** One walk in document order carries the facts that hold for
  everyone at each position: the negated `when` of each skip and terminate
  passed, the `when` of each page and group entered, the choices with
  `terminate` not picked, and, after a required question with no `when` (and
  a choice without one), that it was presented, answered and not null. A skip
  only jumps forward, so its jump is waiting when the walk reaches its
  destination, where the facts of every path in are intersected; so are the
  paths around and through a conditional page or group, and, after a loop,
  zero passes and the last one. A jump into or out of a loop carries nothing.
- **Forgetting.** Passing an element drops every fact that reads it, in the
  current state and in each jump still on its way. A page drops the facts
  about all its elements before judging any of them, a shuffled group about
  all its children, and a loop's body about its own elements.
- **Deciding.** A condition is evaluated in three-valued logic for every
  combination of the answers it and its facts read, where the answer has a
  fixed set of values: a `radio` value (its choices and null), a `checkbox`
  value (every subset of its choices, and null), a pick-grid row read with a
  literal key, `answered` and `presented`. Every other read is unknown. A
  combination a fact rules out is skipped; if the condition is unknown for any
  remaining one, or true for some and false for others, nothing is reported.
  A domain may hold values that cannot happen (a hidden choice, a pick list a
  checkbox's `min` refuses); that can only silence a finding, never cause one.
- **Naming the routing.** A verdict reached with no fact is left to other
  checks. Otherwise the facts are dropped one at a time while the verdict
  holds, and the finding names the rest, with their paths as related paths.

### Bound

Three limits bound the work. Each one can only make the analysis quieter: a
condition or fact left out is never a reason to report anything.

- **Combinations.** The condition's own answers and the facts that share an
  answer with it, directly or through another fact, are enumerated together:
  at most `NARROWING_COMBINATION_LIMIT` (4,096) combinations. A condition
  whose own answers have more is not judged, and a fact that would take the
  count past the limit is left out. A `checkbox` with 12 or more choices is
  therefore never decided.
- **Steps for one condition.** Each combination evaluates the condition and
  every fact taken, so the work is the combinations times the total size of
  those expressions, counted in nodes. At most `NARROWING_STEP_LIMIT`
  (262,144) such steps are spent on one condition. Facts are taken in survey
  order, and taking stops at the first one that does not fit; a condition
  that does not fit on its own is not judged.
- **Steps for the survey.** At most `NARROWING_SURVEY_STEP_LIMIT` (33,554,432)
  steps are spent on the whole survey. A condition that would go past them is
  not judged, so in a survey that reaches the limit, conditions late in the
  survey may go unreported.

Naming the routing costs nothing more: the evaluation that decides a condition
also records which facts rule out each combination, and facts are dropped
from that record. The walk that carries the facts does work for each element
times the facts in force there, outside these limits, which is small next to
the rest of the verification.

Measured with Node 24 on an Apple M1 Max. Narrowing time is the analysis
alone; verification is all checks, the analysis included. The examples are
averaged over 20 runs, the synthetic surveys over 3.

| Survey                                                                                    | Narrowing | Verification | Reported           |
| ----------------------------------------------------------------------------------------- | --------- | ------------ | ------------------ |
| `examples/all-resources.osl`, the largest example                                         | 0.12 ms   | 17 ms        | 0                  |
| All 20 valid examples and fixtures together                                               | 0.7 ms    | 70 ms        | 4 (the fixture's)  |
| 1,200 elements: 200 skips, 800 conditions on radios and 6-choice checkboxes               | 0.6 s     | 1.3 s        | 400                |
| The same with 10-choice checkboxes, which put the facts past the combinations             | 0.16 s    | 1.0 s        | 0                  |
| A 100-choice radio, 99 terminates on it and 100 conditions on it                          | 67 ms     | 94 ms        | 100                |
| A 200-choice radio, 199 terminates and 200 conditions: the survey's steps run out         | 0.34 s    | 0.42 s       | 107 of 200 decided |
| A 1,000-choice radio, 999 terminates and 1,000 conditions                                 | 0.10 s    | 0.89 s       | 0                  |
| A 4,000-choice radio, 20 terminates and 50 conditions                                     | 0.14 s    | 0.73 s       | 50                 |
| A 4,000-choice radio and 100 conditions that each list 500 values: too large on their own | 3 ms      | 1.1 s        | 0                  |

In each synthetic survey the time stops growing once the survey's steps run
out; what keeps growing with size is the rest of the verification.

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
