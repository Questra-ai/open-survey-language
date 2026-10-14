# Resource organization and schema review

Reviewed against private OSL `100b24fe068815007478ac6511f4a1c95f00c696` and the
read-only language schema modules at product `abc1b1decae20848ba615e8df18d5450b74d76b0`.
This review does not certify a respondent runtime or all semantic combinations.
This document records the initial audit and the subsequent approved prerequisite.
No termination syntax or resolution migration is implemented here.

## Current prerequisite status

The detailed findings below retain the original audit evidence; their initial
“open” labels must be read with this update:

- Finding 1 is addressed by the generic schema-driven dynamic visitor: validation
  predicates/bounds and nested Content are traversed with their declared scopes
  and expected result types. Missing symbols and provable type mismatches now
  produce findings. This is a documented diagnostic bug fix, not purely file
  organization. Runtime-dependent bounds are not evaluated by the verifier.
- Findings 3 and 4 now include resource-owned output type callbacks, generic
  structural arrays/objects/unions and schema-to-type projection. Existing member
  availability remains compatible in this prerequisite. `closedOutputs` is opt-in;
  the independent oneOf/choiceList PRs own their stricter member migrations.
- Finding 5 is partially addressed: type inference and editor member lookup share
  lexical resource scopes, including forward globals and loop-local bindings.
  Multi-file resolution, fully semantic references/rename, and function-local
  completion are still incomplete. Termination reasons retain legacy global lookup.
- Finding 6 remains: the core compiler and authoring service do not yet enforce
  identical unknown-attribute checks. Successful parsing is not complete validation.
- Finding 7 remains a coverage limitation, not an assertion that all 29 kinds have
  exhaustive per-field/per-output conformance. The prerequisite has 578 source
  tests and 14 repository tests plus real browser/source/packaged editor checks.

The contributor recipe now covers input schemas, dynamic field contracts, output
callbacks, registry metadata, serialization and both editor adapters. The runnable
oneOf and ordinary points examples exercise the same generic structural machinery;
it is not a special ChoiceList type system. See
[dynamic contracts](dynamic-contracts.md) and [adding resources](adding-resources.md).

## Initial audit evidence

## Prioritized findings

1. **P1 — Input constraint expressions bypass scope verification (open).**
   [Common input verifier](../packages/osl-core/src/verifier/input-resource.ts)
   visits `when`, `autoSet`, prompt/instructions and `input.orderFrom`, but never
   traverses `validation`. [ConstraintSchema](../packages/osl-core/src/shared/constraint.ts)
   accepts expression predicates and expression-valued numeric bounds. A valid
   scalar with `validation = [{ kind = "expression", expression = missing.value > 0 }]`
   produces no scope finding. This is source parity, not complete validation.
   Add a dedicated constraint visitor with self-value scope, expression bounds,
   message piping and exact diagnostic locations. Decide the implicit self-value
   vocabulary before fixing; do not treat every string as an expression. Also
   audit `noAnswer.label` and `terminate.message` piping: the latter checks HTML
   balance but not references. The added characterization test intentionally
   records the gap; replace its expectation when the diagnostic fix ships.
2. **P1 — Unknown termination codes silently pass without a registry (open decision).**
   [terminate.ts](../packages/osl-core/src/resources/terminate.ts) only checks codes
   when `terminationCodes.size > 0`; omission defaults to `screenOut`. Adding one
   reason can therefore turn an unchanged terminate into an error in editor/CLI
   diagnostics (`low` verifier findings are rendered as errors). Neither absence
   of a registry nor a missing code creates a built-in reason declaration. Retain
   compatibility now; explicitly choose strict references and/or legacy fallback
   for the migration described below.
3. **P2 — Resource registration and input/output metadata were split (addressed).**
   [resources/index.ts](../packages/osl-core/src/resources/index.ts) separately
   listed the same 29 schemas and kind specs. Input membership was repeated in a
   switch and the common verifier's private union. Output applicability and array
   shape lived in [expressions/members.ts](../packages/osl-core/src/expressions/members.ts).
   The schema union now derives from `RESOURCE_KINDS`; input membership and
   specialized `outputs` are owned by the resource spec; the verifier imports the
   public input union. The existing public member catalog delegates to these facts
   and retains its order, descriptions, callback presence and tri-state results.
   HCL field overrides now live on their resource specs instead of editor switches.
   Shared input mixins and genuinely different answer schemas remain separate.
4. **P2 — Member acceptance is not complete output typing (open).**
   `selected` has no applicability predicate; `entryTrace` returns unknown outside
   scalar. Unknown member names also defer to permissive behavior. Both verifier
   and editor use this permissiveness: for example an asset can get `selected`
   completion even though it is not a documented asset output. Array facts only
   guard particular broadcast patterns, not arbitrary nested result types.
   The new per-resource docs distinguish accepted members from unresolved ones.
   Do not tighten the metadata as a cleanup: that changes diagnostics/completions.
   A later design should distinguish available, unavailable and dependent on the
   concrete answer type, including scalar flavor, matrix answer mode, null/sentinel
   states, sample item type and cross tuple shape. No invented universal answer
   schema or runtime type validator is introduced by this refactor.
5. **P2 — Scope rules and editor resolution differ (open).**
   [collectNames/duplicate checks](../packages/osl-core/src/verifier/index.ts)
   give loop bodies lexical expression visibility but collect termination reasons
   globally, including inside loops; groups share their enclosing scope. Duplicate
   resource names are rejected across the entire tree. Reasons use exact casing;
   [expression lookup](../packages/osl-core/src/verifier/scope.ts) has limited
   case-insensitive Q-code recovery. [Editor lookup](../packages/osl-language-service/src/language-service.ts)
   scans flat declarations and finds a receiver by label; it is not the verifier's
   symbol resolver and does not fully type loop traversals. Native references need
   one explicit symbol policy for kind, scope, duplicates and casing, with matching
   completion, definition and references. Multi-file resolution is not implemented.
6. **P2 — Compile/verify alone is weaker than the shared authoring service (open).**
   A scalar with valid `scalar = "text"`, `prompt`, and `typo = 3` compiles and
   verifies after the mapper drops `typo`. The shared service rejects it as
   `unknown-attribute` via [structural diagnostics](../packages/osl-language-service/src/structural-diagnostics.ts).
   Consumers calling core directly must not infer that successful `compileHcl`
   means all authoring checks ran. Consider moving normative structural checks to
   core and keeping range presentation in the service; that is a separately tested
   API/diagnostic change, not included here.
7. **P3 — Coverage headlines overstated their granularity (documented).**
   The retained 531 source tests are useful, but the seven repository tests include
   one happy-path resource inventory, selected field checks and selected cross
   refinements. They do not constitute per-field, per-output, per-scope negative
   conformance for all 29 kinds. Existing roundtrips validate normalized forms,
   not lossless HCL source preservation. New contract tests cover all 29 kinds'
   output applicability/cardinality against the pre-review snapshot, all named
   kinds' completion/hover, all fixture schemas including nested bodies, input
   required/type failures and termination acceptance boundaries. Remaining holes
   above are not made correct by a green test count. The unregistered
   [acbcPick schema draft](../packages/osl-core/src/resources/acbc-pick.ts) is not
   a thirtieth supported kind: it has no mapper/verifier. Its obsolete parallel
   registration checklist now points to the current contributor recipe; no ACBC
   behavior is enabled.

## Implemented organization and compatibility

A resource module owns its normalized schema/type, HCL mapper, verifier rule,
input-binding flag, specialized output facts and HCL attribute differences. Common
`value`/`presented`/`answered` capabilities retain the public `exposes` field.
The shared member catalog owns descriptions and compatibility defaults, rather
than another list of resource kinds. `outputs` facts are deliberately small;
they are not a new expression evaluator or a complete answer-type algebra.

For the original metadata-only organization change, public exports, HCL/IR
serialization, registry order and existing member policy were preserved. The later
prerequisite additionally fixes missing validation/type findings as documented above. Optional metadata fields
are additive. The fixture `resource-members-0.2.json` was captured from the built
baseline before source edits; `null` means unknown, not unavailable. Existing
schema JSON files and expression catalog should regenerate identically; the
resource field catalog gains links to output contracts.

## Termination references: proposed design, David approval required

The actual declaration is already a named resource, not a separate reason-code
object. Keep that declaration and field name:

```hcl
# Current canonical serialization
terminationReason "screenOut" {
  label = "Not eligible"
  disposition = "screenOut"
}
terminate "exit" {
  code = "screenOut"
}

# Proposed canonical authoring; same declaration and label
terminate "exit" {
  code = screenOut
}
```

Bare identifiers are variable expressions in HCL; the application defines their
bindings. HCL does not require a Terraform-style resource-type namespace.
See the [HCL native syntax specification](https://github.com/hashicorp/hcl/blob/main/hclsyntax/spec.md#expressions).
Use OSL's existing bare resource-name convention, as with `designFile = designCsv`,
rather than inventing a competing `reason.*` registry or a second declaration.

| Layer                     | Today                                                                                                                                                                                       | Proposed change and impact                                                                                                                                                                                                                                                                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Syntax parser             | Both quoted `"screenOut"` and bare `screenOut` arrive through `stripInterp` as the same identifier string. `terminationReason.screenOut` parses as HCL but fails the OSL identifier schema. | Accept a direct traversal root for this field; preserve its expression identity before string flattening. No arbitrary conditional/function expressions initially.                                                                                                                                                                                         |
| Resolution/type checking  | Exact string lookup in a global reason set, only if nonempty.                                                                                                                               | Resolve the referenced symbol and require kind `terminationReason`; reject a scalar of the same name, unknown roots and unsupported traversals with precise spans.                                                                                                                                                                                         |
| Semantics                 | Omitted code means `screenOut`; empty registry bypasses resolution.                                                                                                                         | Decide whether omission is legal, whether built-in reasons exist, and whether undeclared legacy codes warn or error. These are semantic decisions, not HCL syntax fixes.                                                                                                                                                                                   |
| IR/backward compatibility | `code: Identifier`; serialization quotes it; quoted/bare spelling is lost.                                                                                                                  | Prefer keeping canonical IR `code: Identifier` for downstream adapters. Add source reference metadata at the parser/source boundary, not a breaking runtime object, unless expressions are later required. Accept legacy quoted names during a deprecation window. Changing canonical HCL serialization will produce source diffs even if IR is unchanged. |
| Scope                     | Reason registry is program-wide, including nested declarations; exact case.                                                                                                                 | Recommend retaining program-wide unique reason names initially. Explicitly decide whether nested reason declarations should remain allowed. Do not imply loop-local reason symbols without changing resolution.                                                                                                                                            |
| Editors                   | Generic expression/name scanning; no reason-only completion or typed binding check.                                                                                                         | At `terminate.code`, complete only reasons (including valid forward declarations); hover label/disposition, navigate to declaration, find both legacy and native usages, and diagnose the reference token. Verify identical behavior in Monaco and VS Code.                                                                                                |

Migration tests must cover omitted codes, unknown codes with/without a registry,
wrong-kind symbols, case variants, forward reasons, groups, loops, duplicate names,
legacy quoted codes, serialization, and exact shared diagnostics/editor ranges.
Approval must settle strictness/default policy as well as canonical spelling.
No native-reference migration is part of this commit.

## Other simplification opportunities (proposals only)

- **Apply typed resource references consistently.** Before: `designFile = "designCsv"`;
  preferred canonical form: `designFile = designCsv`. Cross already accepts a bare
  file name and verifies file kind, resolved source and allowed MIME through
  [media-references.ts](../packages/osl-core/src/verifier/media-references.ts).
  Reuse the eventual reference mechanism for `table.from`, choice-list sources
  and goto targets, with distinct expected kinds. Do not treat enum literals such
  as `disposition = "screenOut"` or strategy algorithms as resource references.
  Retain string IR and legacy quoted source where possible; improved wrong-kind
  checking and reference spans need explicit diagnostic compatibility tests.
- **Keep cross modes explicit through their existing discriminator.** Generate
  mode is the absence of `designFile`; import mode is its presence. Keep `strategy`,
  prohibits, partial profiles, holdouts and alternative-specific rules forbidden
  in import mode. Avoid adding redundant `mode = "import"` alongside `designFile`.
  Internally a future generate/import schema union could replace part of the large
  refinement block, but must preserve refinement paths/messages and the current
  HCL mapper. Sample `.assigned` is `T[rounds][pickN]`; cross `.assigned` is
  `Tuple[tasksPerVersion][conceptsPerTask]`. Shared array metadata does not make
  these resources semantically interchangeable.
- **Prefer native expressions only in expression-valued fields.** Before:
  `when = "${q1.value > 18}"`; after: `when = q1.value > 18`. Both unwrap today.
  A plain quoted `"q1.value > 18"` is a string literal, not the same predicate.
  Keep content/template strings and identifiers distinct. HCL parsing and the
  Acorn-backed normalized expression pipeline are separate layers; accepting HCL
  syntax does not establish complete HCL evaluation semantics. Audit operator,
  null, collection and function behavior before promising native semantic parity.
- **Make HCL attribute/block differences declarative, not more syntaxes.** The
  existing `holdout` blocks versus IR `holdouts`, quota `bucket` blocks, and
  function statements should be documented next to their resource definitions.
  This refactor relocates existing attribute differences without inventing parallel
  object/block spellings. Any consolidation later needs explicit parser and
  serializer migration tests, including malformed and partially edited source.

## Decisions awaiting David

1. Approve `code = screenOut` as the canonical typed reference while retaining
   `terminationReason "screenOut"` declarations and string IR?
2. For omitted/unknown codes, require explicit declarations immediately, retain
   legacy permissiveness temporarily with warnings, or define actual built-ins?
3. Keep reasons program-wide (including nested declarations), or prohibit nested
   declarations in the future? No new namespace is needed for the first option.
4. Constraint verification is now implemented in the prerequisite. Decide whether
   to unify unknown-attribute validation in core and the authoring service next;
   that remaining API/diagnostic change requires negative fixtures.
