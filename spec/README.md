# QSL — working draft 0.2.0

This is the current full QSL language contract, based on the authoritative language
schema, HCL mapping, expressions and verifier at source snapshot
`abc1b1decae20848ba615e8df18d5450b74d76b0`. It replaces the 0.1 teaching dialect.
`main` is the accepted working draft; no release tag or public standard is implied.
The 30 registered resource kinds are supported, including cross designs, all input
forms, functions, loops and the complete registered expression vocabulary.

The normative contract consists of this document, the generated [resource schemas
and catalog](fields.md), [expression reference](expressions.md), and the canonical
mapping/refinement/verification rules linked by the catalog. JSON Schema alone
cannot encode cross-field refinements. Those rules and executable conformance tests
are part of this draft, not optional implementation advice. A prose/code conflict
is a defect to fix in the same PR. MUST and MUST NOT express requirements.

## Text and normalized representation

The sole document extension is `.qsl`. The syntax is HCL2: resource blocks,
`key = value` attributes, quoted strings and heredocs, lists, object maps, numbers,
booleans, null, and `#`, `//` or block comments. Attributes obey HCL newline rules.
The pinned HCL parser supplies syntax diagnostics; the QSL mapping then constructs
an ordered program array. HCL acceptance alone does not imply QSL validity.

`metadata { ... }` is anonymous. Other resource declarations have one quoted name,
for example `scalar "Age" { ... }`. Names MUST start with an ASCII letter,
contain only letters/digits/underscores, and be at most 64 characters. Resource
names and choice values are stable identities; display labels are not identities.
The verifier checks duplicate names in composition scopes. Each normalized resource
has a `kind` discriminator; named resources also have `name`. The serializer emits
canonical HCL rather than preserving comments or original formatting.

Each resource's `fromHcl` mapping specifies its surface syntax. Notably, `choice`,
`attribute`, `holdout`, `bucket`, `param` and function statement blocks are nested
syntax, not extra top-level resource kinds. `group` and `forEach` contain resource
bodies. Normalized `kind`, `name` and `body` fields are supplied by block structure,
not authored as ordinary attributes (metadata has its own authored `name`).
See [all-resources.qsl](../examples/all-resources.qsl) for every resource kind and
[cross.qsl](../examples/cross.qsl) for a complete generated cross design consumer.

## Resources, types and answers

The [generated catalog](fields.md) enumerates every field, nested union, required
value, default and bound. The kinds form these families:

- Study/data: `metadata`, `choiceList`, `table`, `image`, `video`, `audio`, `file`.
- Inputs: `scalar`, `oneOf`, `manyOf`, `orderOf`, `matrix`, `cardSort`,
  `maxdiffPick`, `conjointPick`, `videoResponse`, `textHighlight`.
- Presentation/data flow: `present`, `receive`, `compute`, `function`.
- Composition/control: `group`, `forEach`, `goto`, `quota`, `terminate`,
  `terminationReason`.
- Assignment/design: `sample`, `cross`.

Scalar data types include text, paragraph, number, integer, boolean and date. Selection resources
retain typed choice values and labels. Multi-selection and ranking produce arrays;
matrices use their declared answer modes. Card sorting, conjoint and MaxDiff use
their own schema-defined shapes, rather than being aliases of single selection.
Text highlights map token keys to markers; video responses bind recording IDs.
Input rendering options, validation constraints, exclusive/other-specify choices,
selection order, randomization and resource tags are defined in the nested schemas.
These authoring contracts do not require this repository to implement respondent UI.

Choice sources support literal choices, named lists, prior selections, filtering,
alignment and runtime expressions. Carry-forward checks resolve compatible bindings;
choice values must satisfy their source and answer schemas. Ordering and randomization
must retain pinned/excluded/grouped choice semantics in the shared expansion utilities.
`compute` binds typed derived values; `receive` declares externally supplied values.
Assets are named typed references; media checks validate existence, kind and MIME.
Tables declare typed tabular data. Content is HTML-bearing text with `${...}` piping;
pipe references and tag balance are checked. Validation is not an HTML sanitizer.

## Expressions and references

Runtime-expression attributes are parsed to the shared Acorn-based expression AST;
HCL interpolation wrappers are normalized by the mapping. Supported constructs include
literals, resource references and members, arithmetic/comparison/logical operators,
conditional expressions, arrays/objects, indexing, registered function/method calls,
arrow expressions, HCL splats and list/object comprehensions. These are language
expressions, not permission to execute arbitrary JavaScript statements or globals.
The AST parser and verifier reject unsupported syntax, unknown helpers and invalid
member use. [The complete registry](expressions.md) defines callable signatures,
member meaning and session fields. There is no invented `join` or `anyContains` helper.

`.value`, `.presented` and `.answered` have distinct capabilities determined by kind.
Selection members preserve scalar versus array shapes. Array property broadcasting
is not implicit: use comprehensions to extract fields. Scope checks also distinguish
lexical loop iterators from named loop resources. Outside a loop, its body bindings
are accessed through the loop name and represent per-iteration arrays; bare body
names do not escape. Nested loop arrays require explicit traversal.

Ordinary references follow resource scope and execution order. Hidden/data resources
have the dependency ordering and allowed forward references implemented in
`order-hidden-resources.ts` and verifier scope rules; the blanket prior-only rule of
0.1 no longer applies. Dependencies, unavailable values, incompatible access,
undefined references and type/arity mismatches are checked where statically decidable.
Custom `function` resources declare typed parameters and return types with imperative
HCL statements: `param`, `local`, `set`, `if`/`elseif`/`else`, `for`, `while`,
`try`/`catch`, `raise`, nested `function`, `break`, `continue` and `call` blocks,
plus a `return = expression` attribute. Function value types are string, number,
integer, boolean, null, any and void (where allowed); arrays require an explicit
recursive `items` type. Root functions may contain one level of nested helpers;
deeper nesting is rejected. Their statement union and validation are in the function schema;
function calls participate in expression verification. This repository includes the
language contract, not a general-purpose JavaScript runtime.

## Composition and control

`group` groups nested resources and ordering behavior. `forEach` iterates its declared
source with a lexical iterator and a resource body. Static source/choice/loop expansion
utilities are provided by the core. `goto` targets must resolve to allowed destinations;
forward target existence is distinct from a forward value reference. `when` conditions
control resource participation. Quota buckets define named predicates and absolute or
percentage targets; percentages require a study respondent goal. Termination references
use the `terminate.code` identifier string. HCL mapping defaults an omitted code to
`screenOut`. If the program declares any `terminationReason` resources, the verifier
requires the code to match one; it preserves the current permissive behavior when
no reason registry is declared. The normalized IR does not yet contain a native
reference node for this link. Reachability and termination checks report
statically detectable blocked or inconsistent paths.

Verification is conservative static analysis, not exhaustive execution of every survey
path, a quota service or proof that every expression evaluates successfully for all
respondents. Dynamic values, external assets, quota state and fielding assignments are
runtime responsibilities. Core confidence findings map to editor severities as described
in [diagnostics](diagnostics.md).

## Sample and cross designs

`sample` declares flat-pool selection. `pickN >= 1` and `rounds >= 1` determine output
shape `[rounds][pickN]`. Strategies are balanced, sparse, rotational, leastFill, random
and weighted. Least-fill can declare balancing expressions and a quota sheet;
weighted designs carry item weights. `.assigned` exposes the selection rounds.

`cross` declares choice-based conjoint designs. `conceptsPerTask >= 1`,
`tasksPerVersion >= 1` and `versions` in 1–999 determine the design dimensions.
There must be at least two attributes, each with at least two typed levels. Attribute
labels, level randomization and overlap preferences belong to the attribute schema.
Generated designs select balancedOverlap (default), completeEnumeration, shortcut
or random. Fielding versionAssignment is independently leastFill (default) or quota.

Generation supports prohibited attribute-value combinations, partial profiles with
attributesShown/alwaysShow, fixed holdout concepts, and alternative-specific rules
mapping a primary attribute's levels to visible attributes. Refinements validate
references, levels, counts, primary-before-dependent ordering and incompatible
combinations. Each prohibit is a nonempty sparse attribute-to-level map; matching all entries
forbids a concept, and multiple prohibits compose disjunctively. Holdouts are authored as `holdout`
blocks and normalized to the `holdouts` array.

Import mode sets `designFile` to a named `file` resource with CSV, TSV or plain-text
MIME. Dimensions remain explicitly authored. Imported designs exclude generation
strategy, prohibits, partial profiles, holdouts and alternative-specific rules; they
are not silently treated as generated designs. This language tool validates the
reference and declared contract, not the downloaded file's statistical quality.

`cross.assigned` has shape `[tasksPerVersion][conceptsPerTask]`. A `forEach` consumes
tasks and a `conjointPick` consumes each task's profiles. The language and verifier
cover design declaration and consumption; constructing statistical designs and
assigning versions across respondents require a separate execution implementation.

## Conformance and evolution

A conforming authoring tool must use these mappings, schemas and verification rules,
and preserve diagnostic source ranges. Both editor adapters use the same service.
Golden tests pin completion, hover and diagnostic behavior; full core tests pin
parsing, serialization, expressions, composition and design constraints. Normalized
IR roundtrips are required for the synthetic examples.

This draft covers all currently registered authoritative language kinds and shared
language utilities. It intentionally excludes product servers, respondent rendering,
AI authoring instructions, vendor migration guidance and deployment integrations.
Future language features require coordinated spec/schema/parser/verifier/editor/test
changes as applicable; see [contributing](../CONTRIBUTING.md) and
[governance](../GOVERNANCE.md).

## Non-normative design discussion

The [oneOf authoring and answer proposal](../docs/oneof.md) is a draft for review.
It does not change this specification, generated schemas, accepted syntax or
runtime behavior. Proposed examples require a separate matching implementation
and migration decision before becoming normative.

Declared page identity, membership and static ordering are specified in [pages](../docs/pages.md). Page references use native HCL identity access (`PageName.id`); section/slot/resource reviewer-label annotations are removed. Meaningful labels remain. Questionnaire provenance is removed; internal HCL diagnostic/navigation ranges and data/media asset locations remain. See [migration](../docs/source-mapping-removal.md).

Input defaults, dynamic editability and opaque presentation tags are specified in [input behavior](../docs/input-behavior.md).
