# Adding or changing an element

This guide is for contributors. It describes how an element kind is built in
the code, and what a change to one has to touch. The language itself is
defined in the [specification](../spec/README.md); a change to an element
changes its spec page in the same pull request.

Elements are called resources in the code. Each kind lives in one module,
`packages/osl-core/src/resources/<kind>.ts`, which owns everything about it:
the normalized schema and TypeScript type, the HCL mapping, the outputs
expressions can read, and the verifier rules that are not structural.

## The parts of a kind

A kind is a `ResourceKindSpec` built with `defineResource` from
`resources/definition.ts`:

| Part            | What it is                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`          | The block type, such as `radio`.                                                                                                                                                                                                                                                                                                                                                                           |
| `schema`        | A Zod schema of the normalized element, with a `kind` literal and, for a named kind, `name`. Infer the TypeScript type with `z.infer` unless a recursive body needs an explicit type.                                                                                                                                                                                                                      |
| `description`   | One line, shown in hover and in the generated [field catalog](../spec/fields.md).                                                                                                                                                                                                                                                                                                                          |
| `authoring`     | `named` (`radio "Q1" { … }`) or `anonymous` (`metadata { … }`).                                                                                                                                                                                                                                                                                                                                            |
| `members`       | The closed set of outputs an expression can read. Each member has a Zod `schema`, a `description` and an `example`, and optionally a `type(resource, context)` callback for a type that depends on the element's own fields, and an `availability` for a member only some elements of the kind have (`selected` only where `choices` is declared). Reading any member a kind does not declare is an error. |
| `inputBinding`  | `true` for a question: it takes part in the shared input checks and tooling.                                                                                                                                                                                                                                                                                                                               |
| `fromHcl`       | Maps the parsed HCL body to the normalized element. A schema alone does not read anything: a field the mapper drops is lost.                                                                                                                                                                                                                                                                               |
| `toHcl`         | Only for a surface form the shared serializer cannot write. It receives `attribute`, `expression` and `block` helpers rather than writing quoting and indentation itself.                                                                                                                                                                                                                                  |
| `hclAttributes` | `{ add, omit }`: the only differences between the schema's fields and the attributes written in HCL. Every other attribute is derived from the schema, and anything else is reported as an unknown attribute.                                                                                                                                                                                              |
| `verify`        | Rules that are not structural: references to other elements, cross-field limits, scope. Shared traversal already checks every expression and content field.                                                                                                                                                                                                                                                |

`defineResource` derives `exposes` (`value`, `presented`, `answered`),
`outputs` (whether each member is a list) and `outputType` from `members`. The
verifier, the language service and the generated references all read those,
so a member is declared once.

`outputSchema(members)` builds a snapshot schema of the outputs, which the
spec generator writes to `spec/outputs/<kind>.json`. Cross-field consistency
of a snapshot is a refinement on that object (see `RadioAnswerSchema` and
`CheckboxAnswerSchema`), not a second copy of its fields.

## Fields and expressions

Fields are ordinary Zod schemas. Three helpers mark what is not plain data:

- `ContentSchema` for content: Markdown with `${…}` slots. It is translatable
  and its slots and markup are checked.
- `DisplayTextSchema` for plain human-readable text without slots, such as a
  `placeholder`. It is translatable. Map it with `ctx.readPlainText`, which
  reads it as literal text and refuses a slot.
- `expressionField(result, options)` for an expression, where `result` is the
  type the expression must produce: a Zod schema, a type name such as
  `"boolean"`, or `"resourceValue"` for the element's own value type (used by
  `default` and `autoSet.value`). `options.bindings` declares names the
  expression may use beyond the survey's own.

The marks are kept in a private metadata registry, not in the normalized JSON
or the exported JSON Schema, and they survive `optional`, unions, arrays and
refinements. `shared/dynamic-fields.ts` walks every marked leaf of every kind:
the verifier resolves its references and checks its type, the translation
tooling lists its text, and `spec:generate` writes the inventory to
[dynamic-fields.json](../spec/dynamic-fields.json). A new expression or
content field therefore needs no extra verifier call.

Shared field sets: `ELEMENT_FIELDS` (`when`, `annotations`) in
`shared/element-fields.ts`, and `INPUT_FIELDS` (`prompt`, `instructions`,
`validation`, `autoSet`, `default`, `disabled`, `optional`) in
`shared/input-fields.ts`, with `readInputFields` to map them. A kind takes the
fields it has from these and no others. The choice questions share
`resources/choice-question.ts`, the grids `resources/grid.ts`, and the typed
inputs `resources/typed-input.ts`. A choice entry's settings have one written
form, `WRITTEN_SETTINGS` in `shared/choice.ts`, used both to check a literal
entry inside a list expression and to type a list read from an element.

## Types

`expressions/value-types.ts` holds the small type model: primitives, lists,
records, objects and unions, with `any` for what cannot be known (a design
table without declared columns, a cycle). `schemaValueType` projects a Zod
schema into it. A member's `type` callback refines its schema's type from the
element's own fields, for example a `radio`'s `value` from its choice values,
and falls back to the schema's type. An answer includes `null` for the
unanswered state. Known conflicts are errors; unknown values are let through
and still get scope and reference checks.

## Registering a kind

1. Write the module. Mark each declaration meant for consumers with
   `/** @public */` on the line before its `export`.
2. Import the kind once in `resources/manifest.ts`. The `Resource` and
   `InputResource` unions, `ResourceSchema` and every inventory in the tests
   derive from the manifest. Nested bodies (`page`, `group`, `forEach`) take
   their schema late, through `resources/nested-body.ts`.
3. Run `npm run resources:generate`. It rewrites
   `resources/catalog.generated.ts`, which exports the marked declarations and
   records each kind's source file.
4. Decide, kind by kind, whether the new kind belongs to the families that
   are listed by hand: what a `page` or `group` may hold (`PAGE_BODY_KINDS`,
   `GROUP_BODY_KINDS`), what a `skip` may target
   (`resources/skip-targets.ts`), and the presented elements that are a page
   of their own. Nothing joins a family by resemblance.
5. Check the surface forms the shared code does not cover: the scanner and
   assembler in `parse-hcl/`, source ranges in `parse-hcl/source-path.ts`,
   structural diagnostics in the language service, and the serializer.

## What a change ships with

A language change ships its parser, schema, verifier, language-service,
fixture, test and specification changes together:

- **Specification.** The element's page under `spec/elements/` and, for a
  rule shared by several elements, [the shared rules](../spec/language.md).
  Every OSL snippet in them is checked by `tests/markdown-snippets.test.mjs`;
  see [contributing](../CONTRIBUTING.md#osl-snippets).
- **Example.** One block for the kind in `examples/all-resources.osl`, and a
  focused example when the element is used in a combination worth showing.
- **Tests.** Positive and negative cases for the parser, the schema and the
  verifier, with exact diagnostic codes, messages and ranges; a round trip
  HCL → normalized → HCL → normalized; each output's type; nested scope.
- **Member baseline.** `fixtures/resource-members.json` lists, per kind, each
  member it has as `[available, isList]`, with `null` for a list shape that
  depends on the element. Update it deliberately; it is not regenerated.
- **Editor cases.** One JSON case in `fixtures/resource-output-goldens/`
  (source, a member with its expected type and offsets, forbidden members, an
  invalid source with its exact diagnostics). The same case runs in the
  language service, in Monaco in a real browser, and in the VS Code extension
  from source and from the packaged VSIX.
- **Generated files.** `npm run spec:generate` rewrites `spec/schemas`,
  `spec/outputs`, `spec/fields.md`, `spec/expressions.md`,
  `spec/dynamic-fields.json` and the keyword list of the TextMate grammar.
  Review the diff; never edit those files by hand.
- **Changelog.** The `CHANGELOG.md` entry for the release.

Then run the checks in [verification](verification.md). The adapters in
`packages/osl-vscode` and `packages/osl-monaco` translate editor APIs only and
change only when that translation does.
