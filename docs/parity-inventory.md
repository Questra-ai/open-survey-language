# Full current QSL parity inventory

Target: product source commit `abc1b1decae20848ba615e8df18d5450b74d76b0`, inspected read-only.
Authoritative root: `plugins/publish-plugin/packages/schema/src`; editor behavior:
`plugins/publish-plugin/packages/language-services/src`. This inventory supersedes
the original teaching-subset goal. All rows below are implemented in the 0.2 working draft. The selected authoritative
modules, 531 retained source tests, full-registry fixture and editor integration
checks provide the parity evidence; see verification.md.
This is source-contract coverage, not exhaustive semantic validation. The
[independent resource review](resource-review.md) documents unchecked constraint
expressions, permissive outputs, reference/scope differences and coverage limits.

| Previous gap                              | Authoritative source                                                                                                  | Required implementation and evidence                                                                                                                                                          |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scalar/free text and additional inputs    | resources/scalar.ts, order-of.ts, card-sort.ts, video-response.ts, text-highlight.ts                                  | Exact schemas, HCL mapping, validators, all input registry entries in editors                                                                                                                 |
| Full matrix/research questions            | resources/matrix.ts, maxdiff-pick.ts, conjoint-pick.ts; shared/matrix-answer.ts                                       | All answer modes, expression-backed sources, anchors, dual choice, full conjoint options; remove invented tutorial metadata                                                                   |
| Lists/tables/assets/content               | resources/choice-list.ts, table.ts, asset.ts, present.ts, receive.ts                                                  | Typed lists, imported data/assets, media reference checks, full content model                                                                                                                 |
| General expressions and indexing          | expressions/parse.ts, functions.ts, members.ts, globals.ts; verifier/expression-checks.ts                             | Acorn expression AST, comprehensions/splats, computed keys, functions/members/session scope and types                                                                                         |
| Loops/groups/functions/control            | resources/for-each.ts, group.ts, function.ts, function-statements.ts, goto.ts, quota.ts                               | Nested scopes, iterator bindings, custom functions, branches and quotas; composition tests                                                                                                    |
| Forward/hidden dependencies               | verifier/index.ts, scope.ts, reachability.ts; order-hidden-resources.ts                                               | Match source-specific scoping and hidden-resource ordering, not the lesson's blanket prior-only rule                                                                                          |
| Choice sources/filter/order/randomization | shared/choice-source.ts, choice.ts, input-spec.ts; choice-source-expansion.ts, selection-order.ts, randomize-order.ts | Every registered source, typed carry-forward, selection/group order and randomization semantics                                                                                               |
| Sample designs                            | resources/sample.ts, shared/selection-strategy.ts                                                                     | pickN/rounds, weighted/random/leastFill/balanced/sparse/rotational strategies, assigned collection shape                                                                                      |
| Full cross designs                        | resources/cross.ts, shared/selection-strategy.ts; verifier/media-references.ts                                        | Generate/import modes, conceptsPerTask/tasksPerVersion/versions, algorithms, versionAssignment, prohibits, partial profiles, holdouts, alternative-specific rules, file MIME/reference checks |
| Content piping and HTML                   | shared/content.ts; verifier/pipe.ts, html.ts, media-references.ts                                                     | Full content forms and expression checks; HTML verification is not execution                                                                                                                  |
| Complete resource registry                | resources/index.ts                                                                                                    | All 29 registered kinds, field catalog and editor parity tests                                                                                                                                |
| Diagnostics/editor support                | source.ts; language-services/src/*                                                                                    | Same parse/schema/verifier results, completion/hover/definition/references/symbols via shared service in both hosts                                                                           |

Cross generation is a language design declaration. The current schema/verifier
specifies and validates generation and assignment contracts; executing an
experimental-design engine or fielding service is separate from language/editor
tooling. Imported design references must remain real references, not demo arrays.

Implementation sequence: (1) independently complete `.qsl` extension change;
(2) port only the authoritative language schema/parser/verifier/registries and
selected conformance tests, preserving existing Apache notices; (3) inject the HCL
parser at a browser-safe boundary, share the complete service across CLI/VS Code/
Monaco; (4) replace subset prose with a full normative catalog and synthetic
cross-feature fixtures; (5) run complete type/lint/unit/browser/source/VSIX/CI checks.

Excluded: agent glossary/few-shot material, knowledge packages, vendor pattern
reference guidance, API clients, product descriptors/orchestration, survey servers,
respondent UI, credentials and customer fixtures. No product or lesson files are
modified. Existing licenses on imported language modules are retained; licenses
for newly authored repository material and external contribution terms remain pending.
