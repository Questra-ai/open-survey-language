# Changelog

- Add [Writing OSL: lean authoring](spec/authoring.md), guidance on writing the shortest correct definition by hand or by tool: no `page` block for an element alone on its page, a `page` block only to put several elements on one page (declared where the page belongs, its elements written right after it), never `after`; `when` on skipped elements rather than `goto`; one `terminationReason` per outcome with each `terminate` right after the question that decides it; a `choiceList` for choices several questions share; no attributes that equal their defaults; questionnaire labels as names; no comments that restate the code. It ships in the package with the rest of `spec/` and is linked from the specification overview. Language semantics are unchanged.

- Pages are ordered by where they appear in the document, and `after` is gone. A survey's order is now the document's order of page positions: a declared page sits where its `page` block is written, and a presented element (a question, `present` or `group`) that names no page is a page of its own, where it is written (a `forEach` sits where it is written and is never on a page), so a question alone on its page needs no `page` block. The elements of a declared page are ordered among themselves by where they are written, wherever that is relative to other pages' content. The specification now defines what an element with no page does, which it previously left to consumers, and how groups (`separator = "merge"` is the default; a group that names a page is one page), loops, `goto` (it goes to its target's page), `terminate`, `quota` and randomization fit in; see [order](docs/pages.md#order). This is a breaking change:
  - `after` on a page is an error at the attribute: "`after` is not a page attribute; pages are ordered by where they are declared — remove `after` and move this page declaration to where the page belongs in the survey". A normalized page that carries `after` fails schema validation with the same message. `PAGE_AFTER_MESSAGE` is exported. Migrate by removing `after` and moving the declarations into the order it described; see [order migration](docs/pages.md#order-migration).
  - The page ordering-cycle finding is removed. `resourceReferenceGraph` has membership edges only (`ResourceRelationship.relation` is `"membership"`), and its `pageOrder` lists the top-level positions in document order: each `page` declaration, each top-level presented element that names no page and each top-level `forEach`. `spec/dynamic-fields.json` no longer lists `page.after`, and the page schema has no `after` property.
  - Reachability is judged at page positions: an element on a declared page is unreachable when its page is declared after an unconditional `terminate` or inside the span an unconditional `goto` skips, wherever the element is written, with a message that names the page; a `goto` to an element on a page lands at that page's position.

- The Monaco grammar tells more apart, so a theme can colour OSL the way editors colour HCL: the name that opens a nested block is `type` (a resource kind stays `keyword`), an identifier a parenthesis follows is `function`, and `for`, `in`, `if`, `else`, `endif` and `endfor` are `keyword.control`.
- Make the Monaco integration and the browser parser part of the root package, so an application that installs `@questra-ai/osl` as a pinned git dependency can build an OSL editor. New entries: `@questra-ai/osl/monaco` (`registerOsl(monaco, parser)` and `OSL_LANGUAGE_ID`; `monaco-editor` is now an optional peer dependency of the root package), `@questra-ai/osl/browser-parser` (`createBrowserParser`, which now loads the Go runtime shim itself in this entry) and `@questra-ai/osl/browser-parser/parser.wasm.gz` (the parser WebAssembly, copied unmodified from the pinned parser package, for the application to serve from its own origin). The root `prepare` build now also emits these files. `createBrowserParser` accepts gzip-compressed WebAssembly and inflates it in the browser, accepts bytes as well as a URL, and no longer caches a failed load, so a later call retries. The Monaco adapter gains a language configuration (comments, brackets, auto-closing pairs) and a fuller syntax grammar: attribute names, `true`/`false`/`null`, block comments, string escapes, `${…}` interpolation, heredocs, operators and brackets are now classified, where only resource kinds, strings, line comments and numbers were before. See [Monaco in a web application](README.md#monaco-in-a-web-application). Language semantics are unchanged.

- Rename the packages to the `@questra-ai` scope. The root package a consumer installs is now `@questra-ai/osl` (was `open-survey-language`), so imports are `@questra-ai/osl/core` and `@questra-ai/osl/language-service`; the `exports` map and the `osl-verify` bin are unchanged. Workspace packages are `@questra-ai/osl-core`, `@questra-ai/osl-language-service`, `@questra-ai/osl-cli`, `@questra-ai/osl-browser-parser` and `@questra-ai/osl-monaco`. The VS Code extension keeps the name `osl`. The scoped manifests declare `publishConfig.registry` for GitHub's package registry; nothing is published. This is a breaking change for consumers: update the dependency key and import specifiers. Language semantics are unchanged.

- License the repository under Apache-2.0 and prepare it as an open-source project. Add `LICENSE` (root and every package), `NOTICE`, `CODE_OF_CONDUCT.md` (Contributor Covenant 2.1) and `SECURITY.md`; every manifest declares `"license": "Apache-2.0"` and points to this repository. Contributions are accepted under Apache-2.0 (inbound = outbound, no CLA). Third-party components keep their own licenses. Nothing is published to a registry or marketplace. Language semantics are unchanged, but the text of some diagnostics changed, so consumers that match on message text need updating:
  - Rejected constructs are worded as language rules: `… was removed` is now `… is not supported` (`minDwellSeconds`, `scalar.entryTrace`, `input.widget`, resource placement `section`/`slot`/`label`); `… is no longer accepted/supported` is now `… is not accepted/supported` (`forEach` `where`/`when`, per-choice `dispositions`); `no longer accepts` is now `does not accept` (`cross` `pickN`/`rounds`/`assignmentStrategy`); `strategy no longer uses` is now `strategy does not use` (`cross`/`sample` `family`/`method`).
  - `contested`: "`contested` is not an OSL attribute; reviewer annotations are not part of a definition — remove it".
  - `source` on a resource or choice: "`source` is not an attribute of this resource; a definition carries no questionnaire source mapping — remove it" (choices: "`source` is not a choice attribute; …").
  - `cardSort`: "cardSort has fewer than 2 static cards; a card sort needs at least two cards" and "cardSort has fewer than 2 static categories; a card sort needs at least two categories".
  - Strict-pending media: "… and the verifier is in strict-pending mode, which requires resolved sources; provide a concrete source."
  - `fromAsk` with a non-`selected` `align.selection`: "… has no \"fromSelections\" equivalent; use an expression source instead."
  - Descriptions of `receive`, `videoResponse`, `cross`, `function` and the matrix `answerCount` member are reworded; see `spec/fields.md` and `spec/expressions.md`.

- Version authored formats by major version only. The translation file `format` is now `osl-translations/0` (was `osl-translations/0.2`, which is no longer accepted): the tag carries the format's major version as a bare non-negative integer, with no minor, patch or draft part. `0` is the pre-release major and may still break; from `1`, changes within a major version are additive and only a breaking change increments it. A well-formed tag of another major version is reported as unsupported (`unsupported translation file version 1`), any other value as malformed; both are exit code 2. Translation file readers now ignore top-level members they do not recognise instead of rejecting the file (`TranslationFileSchema` and `spec/schemas/translation-file.json` are no longer closed). `@questra-ai/osl-core` exports `TRANSLATION_FILE_MAJOR`. Definitions (`.osl`) and the compiled program carry no version and are unchanged. The specification gains a [Versioning](spec/README.md#versioning) section. Package versions (`0.2.0`) are release metadata and are unchanged.

- Add translations. `metadata.locale` is the source locale and the new optional `metadata.locales` lists target locales (a `schema` error if it contains the source locale or repeats a tag). Every resource kind accepts an optional inline `translations` attribute mapping a target locale to field keys and translated text (`translations = { fr = { prompt = "…", "choices.weekly.label" = "…" } }`); nested objects are equivalent to dotted keys and the normalized resource stores flat keys. Translation files (`*.translations.json`, format `osl-translations/0.2`, one target locale each, keyed by element name and field key; `@metadata` addresses the metadata block) supply the same entries and take precedence over inline text. Human-readable fields are derived from the schemas: every content field plus a new plain display-text marker on `metadata.name`, asset `alt` and matrix `answer.prefix`/`answer.suffix`. New verifier findings, only when locales or translations are present: missing translations per target locale (`medium`, once per element), orphaned entries (`medium`), translated text whose `${...}` references differ from the source (`low`), undeclared or source-locale translations (`medium`). New core APIs: `createTranslationIndex` (`resolve`, `report`, `localize`, `merge`), `translatableFields`, `parseTranslationFile`, `translationReport`, `localizedText`, `localizeProgram`, `mergeTranslations`, `extractTranslationFile`, `serializeTranslationFile`; `verifyProgram` and the language service accept translation files. `osl-verify` gains `--translations` and `--print program|hcl`, and its JSON report gains a per-locale `translations` member. Normalized schemas for all 30 kinds gain optional `translations`; `spec/schemas/translation-file.json` is new. Existing definitions gain no diagnostics. See [translations](docs/translations.md).

- Add freeform `annotations`: an optional opaque key-value attribute on every resource kind, including `page`, `group`, `forEach` and `metadata` (`annotations = { "ui/component" = "mannequin" }`). Keys are non-empty strings, namespaced by convention (`namespace/name`); values are JSON-compatible literals. Annotations are not expressions and are not interpolated: a bare expression or HCL template sequence is a `parse` error and `$${` / `%%{` produce literals. Unknown annotations are valid, preserved in the normalized resource with keys in code-unit order, and round-trip through the serializer. A key outside the convention is a new `medium` (warning) finding; no existing definition gains a diagnostic. Annotations sit alongside presentation `tags`, which remain valid and unchanged and are a candidate for later deprecation. Normalized schemas for all 30 kinds gain the optional `annotations` property; the language service documents the attribute and treats its value as opaque. See [annotations](docs/annotations.md).

- Make the repository consumable as a git dependency pinned to a commit. The root manifest now declares `exports` (`@questra-ai/osl/core`, `@questra-ai/osl/language-service`), the `osl-verify` bin, `files` and its runtime dependencies; a root `prepare` script builds only that surface (Node ESM bundles and `.d.ts` declarations in `dist/`) when it is absent. `@questra-ai/osl-core` additionally exports `parseHcl`, the pinned Node HCL parser. Nothing is published. Language semantics are unchanged.

- Add the OSL logo (`brand/`): an "OSL" wordmark whose O is a radio button with form rows, built from Questra's own logo outlines by `npm run brand`, with SVG/PNG for light and dark backgrounds, the mark alone, a stacked Open / Survey / Language lockup and parts for animation. The README now leads with the logo, the case for OSL and a verified example. Language semantics are unchanged.

- Reorganize the specification around its goals, shared language machinery, individual element guides, survey examples and governance. Use lower camel case resource IDs throughout authoring examples and their references; language semantics are unchanged.

- Retire scalar entryTrace configuration/output with migration diagnostics; choice-level traces remain unchanged while scalar answer and companion-input semantics are reviewed.
- Require positive manyOf min (default 1); only optional questions permit empty selections, consistently across declarations, defaults and resolved-answer validation.
- Align manyOf with oneOf authoring and closed clean answer contracts, including typed per-choice other text/traces, explicit opt-out and pure resolved-choice validation.
- Remove authored `minDwellSeconds` from pages and shared resource fields. Page relationships now require explicit identity access (`page = preferences.id`, `after = intro.id`); bare/quoted/computed alternatives are rejected. Pages expose stable `id` alongside telemetry, with typed graph identity retained. See [page identity migration](docs/pages.md#explicit-identity-migration).

- Add typed input `default` initialization and dynamic server-authoritative `disabled` editability. Add opaque resource `tags` and replace the presentation-only `input.widget` enum with documented tag migration. Preserve autoSet, choice locking, ordering and genuine input semantics. See [input behavior](docs/input-behavior.md).

- Add implicit server-inferred `page.telemetry.elapsedSeconds` (`number | null`), a consolidated typed output schema and pure timing reference helpers. Same-visit retry/error/resume preserves start; accepted advancing response freezes duration; revisits start fresh. No client instrumentation or respondent-server integration. See [page timing](docs/pages.md#server-inferred-page-timing).

- `contested` reviewer annotations and their public schema/types are not part of authored OSL. HCL rejects them with guidance; there is no replacement field. See [unsupported attributes](docs/unsupported-attributes.md).

- Resources, choices and configuration outputs carry no questionnaire `source` mapping, and there is no public DocSpan schema/type. HCL rejects such metadata. HCL positions and real data/media asset sources are unaffected. See [unsupported attributes](docs/unsupported-attributes.md).

- Pre-release page migration: declare top-level pages, use native typed `page = name` membership and optional `after = Name` ordering. Check missing/wrong-kind/ambiguous/cyclic relationships and expose a static graph. Remove placement section/slot/reviewer-label fields while preserving meaningful labels. Shared editor completion/hover/navigation and migration examples are covered in [pages](docs/pages.md).

- Draft oneOf contract: direct expression choices and predicate shorthand; resource-specific input validation, closed typed answer outputs and exported snapshot schema. See docs/oneof.md for intentional migration effects and consumer-runtime limitations. No termination migration.

## 0.2.0 — unreleased working draft

Resource maintenance review: derive the schema union from the registry; colocate
input membership, specialized output facts and HCL field overrides with resource
definitions. Preserve syntax, IR, public member contracts and diagnostic behavior.
Add input/output contributor guidance, per-kind contract regression coverage, and
separate proposals for typed termination references and known validation gaps.

All 30 resource kinds, full cross/sample designs, expressions, composition and
function statements share schema/parser/verification between CLI and editors. Both
adapters use the host-neutral service; browser parsing uses the same WASM as Node.
Complete nested schemas and expression catalogs are generated.

### Shared structural validation prerequisite

- Add resource-owned produced types, schema-linked dynamic validation, generic
  structural inference and shared lexical editor typing. Known incompatible
  expressions now receive diagnostics; unresolved runtime values remain conservative.
- Preserve existing termination syntax/default/lookup compatibility. No native
  termination migration is included.

### choiceList outputs

- Expose typed choiceList.choices configuration arrays and reject unavailable or
  misspelled top-level dictionary members.
- Export a detached configuration projection and output schema; validate typed
  duplicate values. No template/runtime execution.

### Resource contract infrastructure

- Derive resource/input unions from one typed manifest; generate explicit opt-in
  exports and source links. Add resource-owned output declarations and HCL encoding
  hooks, a common member view for docs/editors/verification, and discovered shared
  authoring cases. Existing main resource semantics remain unchanged.
