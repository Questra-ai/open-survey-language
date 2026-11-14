# Changelog

- Add translations. `metadata.locale` is the source locale and the new optional `metadata.locales` lists target locales (a `schema` error if it contains the source locale or repeats a tag). Every resource kind accepts an optional inline `translations` attribute mapping a target locale to field keys and translated text (`translations = { fr = { prompt = "…", "choices.weekly.label" = "…" } }`); nested objects are equivalent to dotted keys and the normalized resource stores flat keys. Translation files (`*.translations.json`, format `osl-translations/0.2`, one target locale each, keyed by element name and field key; `@metadata` addresses the metadata block) supply the same entries and take precedence over inline text. Human-readable fields are derived from the schemas: every content field plus a new plain display-text marker on `metadata.name`, asset `alt` and matrix `answer.prefix`/`answer.suffix`. New verifier findings, only when locales or translations are present: missing translations per target locale (`medium`, once per element), orphaned entries (`medium`), translated text whose `${...}` references differ from the source (`low`), undeclared or source-locale translations (`medium`). New core APIs: `createTranslationIndex` (`resolve`, `report`, `localize`, `merge`), `translatableFields`, `parseTranslationFile`, `translationReport`, `localizedText`, `localizeProgram`, `mergeTranslations`, `extractTranslationFile`, `serializeTranslationFile`; `verifyProgram` and the language service accept translation files. `osl-verify` gains `--translations` and `--print program|hcl`, and its JSON report gains a per-locale `translations` member. Normalized schemas for all 30 kinds gain optional `translations`; `spec/schemas/translation-file.json` is new. Existing definitions gain no diagnostics. See [translations](docs/translations.md).

- Add freeform `annotations`: an optional opaque key-value attribute on every resource kind, including `page`, `group`, `forEach` and `metadata` (`annotations = { "ui/component" = "mannequin" }`). Keys are non-empty strings, namespaced by convention (`namespace/name`); values are JSON-compatible literals. Annotations are not expressions and are not interpolated: a bare expression or HCL template sequence is a `parse` error and `$${` / `%%{` produce literals. Unknown annotations are valid, preserved in the normalized resource with keys in code-unit order, and round-trip through the serializer. A key outside the convention is a new `medium` (warning) finding; no existing definition gains a diagnostic. Annotations sit alongside presentation `tags`, which remain valid and unchanged and are a candidate for later deprecation. Normalized schemas for all 30 kinds gain the optional `annotations` property; the language service documents the attribute and treats its value as opaque. See [annotations](docs/annotations.md).

- Make the repository consumable as a git dependency pinned to a commit. The root manifest now declares `exports` (`open-survey-language/core`, `open-survey-language/language-service`), the `osl-verify` bin, `files` and its runtime dependencies; a root `prepare` script builds only that surface (Node ESM bundles and `.d.ts` declarations in `dist/`) when it is absent. `@osl/core` additionally exports `parseHcl`, the pinned Node HCL parser. The manifest stays `private` and `UNLICENSED`; nothing is published. Language semantics are unchanged.

- Add the OSL logo (`brand/`): an "OSL" wordmark whose O is a radio button with form rows, built from Questra's own logo outlines by `npm run brand`, with SVG/PNG for light and dark backgrounds, the mark alone, a stacked Open / Survey / Language lockup and parts for animation. The README now leads with the logo, the case for OSL and a verified example. Language semantics and licensing are unchanged.

- Rename Questra Survey Language (QSL) to Open Survey Language (OSL) in the unreleased 0.2.0 alpha. Source files use `.osl` exclusively; packages/imports use `@osl/*`, directories use `osl-*`, and the CLI is `osl-verify`. Rename editor IDs, commands, syntax scopes, diagnostics, language-service APIs, Monaco registration and test environment variables to OSL. This is a breaking rename with no old-extension or API aliases; survey semantics and licensing are unchanged.

- Reorganize the specification around its goals, shared language machinery, individual element guides, survey examples and governance. Use lower camel case resource IDs throughout authoring examples and their references; language semantics are unchanged.

- Retire scalar entryTrace configuration/output with migration diagnostics; choice-level traces remain unchanged while scalar answer and companion-input semantics are reviewed.
- Require positive manyOf min (default 1); only optional questions permit empty selections, consistently across declarations, defaults and resolved-answer validation.
- Align manyOf with oneOf authoring and closed clean answer contracts, including typed per-choice other text/traces, explicit opt-out and pure resolved-choice validation.
- Remove authored `minDwellSeconds` from pages and shared resource fields. Page relationships now require explicit identity access (`page = preferences.id`, `after = intro.id`); bare/quoted/computed alternatives are rejected. Pages expose stable `id` alongside telemetry, with typed graph identity retained. See [page identity migration](docs/pages.md#explicit-identity-migration).

- Add typed input `default` initialization and dynamic server-authoritative `disabled` editability. Add opaque resource `tags` and replace the presentation-only `input.widget` enum with documented tag migration. Preserve autoSet, choice locking, ordering and genuine input semantics. See [input behavior](docs/input-behavior.md).

- Add implicit server-inferred `page.telemetry.elapsedSeconds` (`number | null`), a consolidated typed output schema and pure timing reference helpers. Same-visit retry/error/resume preserves start; accepted advancing response freezes duration; revisits start fresh. No client instrumentation or respondent-server integration. See [page timing](docs/pages.md#server-inferred-page-timing).

- Remove `contested` reviewer annotations and their public schema/types from authored OSL. HCL rejects them with migration guidance; no review metadata is replaced or moved into another language field.

- Remove authored questionnaire `source` provenance from resources, choices and configuration outputs, including the public DocSpan schema/type. HCL rejects removed metadata. Preserve internal HCL positions and real data/media asset sources. See [migration](docs/source-mapping-removal.md).

- Pre-release page migration: declare top-level pages, use native typed `page = name` membership and optional `after = Name` ordering. Check missing/wrong-kind/ambiguous/cyclic relationships and expose a static graph. Remove placement section/slot/reviewer-label fields while preserving meaningful labels and source provenance. Shared editor completion/hover/navigation and migration examples are covered in [pages](docs/pages.md).

- Draft oneOf contract: direct expression choices and predicate shorthand; resource-specific input validation, provenance retention, closed typed answer outputs and exported snapshot schema. See docs/oneof.md for intentional migration effects and consumer-runtime limitations. No termination migration.

## 0.2.0 — unreleased working draft

Resource maintenance review: derive the schema union from the registry; colocate
input membership, specialized output facts and HCL field overrides with resource
definitions. Preserve syntax, IR, public member contracts and diagnostic behavior.
Add input/output contributor guidance, per-kind contract regression coverage, and
separate proposals for typed termination references and known validation gaps.

Replace the initial teaching dialect with the full current OSL language contract
from the authoritative snapshot. All 29 resource kinds, full cross/sample designs,
expressions, composition and function statements share schema/parser/verification
between CLI and editors. Both adapters use the host-neutral service; browser parsing
uses the same WASM as Node. Generate complete nested schemas and expression catalogs.
This is an incompatible language/IR/API change from 0.1. Re-author old tutorial-only
fields using the normative catalog and synthetic examples. Retain existing Apache
source licensing; new material and external contribution terms remain pending.

## 0.1.0 — unreleased working draft

At this stage, QSL source files used `.qsl` exclusively in CLI, editor associations and examples; the 0.2.0 alpha rename above supersedes this.
HCL remains the underlying syntax.

Initial private specification and tooling repository. Extracted the bounded
teaching compiler/service; added shared-service VS Code wiring, verifier CLI,
browser Go/WASM loader, Monaco adapter/demo, shared conformance fixtures,
governance and release checks. No public release or production-parity claim.

### Shared structural validation prerequisite

- Add resource-owned produced types, schema-linked dynamic validation, generic
  structural inference and shared lexical editor typing. Known incompatible
  expressions now receive diagnostics; unresolved runtime values remain conservative.
- Preserve existing termination syntax/default/lookup compatibility. No native
  termination migration is included.

### choiceList outputs

- Expose typed choiceList.choices configuration arrays and reject unavailable or
  misspelled top-level dictionary members. Preserve dictionary/choice provenance.
- Export a detached configuration projection and output schema; validate typed
  duplicate values and ordered provenance spans. No template/runtime execution.

### Resource contract infrastructure

- Derive resource/input unions from one typed manifest; generate explicit opt-in
  exports and source links. Add resource-owned output declarations and HCL encoding
  hooks, a common member view for docs/editors/verification, and discovered shared
  authoring cases. Existing main resource semantics remain unchanged.
