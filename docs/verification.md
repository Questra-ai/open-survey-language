# Verification evidence — 0.2 working draft

Verified locally on 2026-10-03 with a clean dependency installation on Node 22.15.0,
TypeScript 5.9.3, Vitest 4.1.11, VS Code 1.112.0 and Playwright Chromium 153.0.8010.12.

- `npm ci`, `npm run check`, `npm run lint`, `npm run spec:check`: pass.
- `npm test`: 531 canonical source tests in 23 files and seven repository conformance
  tests pass, with no skipped tests. The latter cover all 29 kinds, every synthetic
  example's HCL/IR roundtrip, cross generate/import refinements, complete field
  completion, shared editor goldens, member hover/navigation and CLI exit codes.
- Build: all packages and the real Monaco app build. The browser dependency graph
  has no VS Code, Node HCL loader or Node built-in imports. Parser WASM is the same
  pinned artifact used by the Node parser.
- `npm run test:browser`: real Monaco/Go WASM loading, shared completion and hover,
  exact Node/browser diagnostics, all-resources/cross/research/matrix examples,
  invalid-edit markers, repair, actual suggestion insertion and hover widget pass.
- `npm run test:vscode`: eight native integration checks pass, including exclusive
  `.qsl` association, full resource vocabulary, cross schema edit/repair, shared
  golden ranges, every example and the verified IR command.
- `npm run package:vsix`, `npm run test:vsix`: installable local VSIX is built; the
  same eight native checks pass from an extracted temporary directory outside the
  repository. Parser dependencies and Apache/MIT/MPL/Go notices are present.
- Clean installation audit reports zero vulnerabilities.

Ignored `artifacts/` holds browser/source/VSIX JSON reports, the browser dependency
input graph, screenshot and `qsl-0.2.0.vsix`. The screenshot was visually inspected
for editor rendering, valid cross source and diagnostics presentation. CI runs the
same verification on Linux and is the remote acceptance gate.

## Resource maintenance review verification

The follow-on review was verified on 2026-10-03 with Node 22.16.0 (native arm64),
TypeScript 5.9.3, Vitest 4.1.11, VS Code 1.112.0 and Playwright Chromium
153.0.8010.12. A clean locked dependency installation reports zero vulnerabilities.

- `check`, `lint`, full build, `spec:generate` and `spec:check` pass. Generated
  normalized schemas and the expression catalog are unchanged.
- All 531 source tests (23 files) and 12 repository conformance/contract tests pass,
  with no skipped tests. Five added tests cover all-kind member behavior,
  input/schema registration, editor member contracts and known termination/input
  verification boundaries. They characterize compatibility, not semantic completeness.
- Real Monaco browser integration passes; the resulting screenshot was inspected.
  Source VS Code and the locally packaged VSIX each pass all eight native checks.
  The packaged check loads from an extracted temporary directory outside the repo.
- Ignored `artifacts/browser-verification.json`, `vscode-source-verification.json`
  and `vsix-verification.json` contain the local results. The private branch must
  also pass the existing CI workflow at its exact pushed head before delivery.

See [resource-review.md](resource-review.md) for prioritized findings and decisions;
[adding-resources.md](adding-resources.md) documents the contributor workflow.

## Scope and remaining limitations

All 29 currently registered authoritative language kinds and their schema/mapping/
verification logic are included. This is a language and tooling repository; it does
not execute a respondent survey, assign quotas across respondents, fetch imported
design matrices, or run a statistical design engine. Static verification is
conservative, not exhaustive proof of runtime behavior. Dynamic values still need
runtime checks in consuming implementations.

The shared service is a library rather than an LSP server. Parsing is whole-document;
browser WASM runs on the main thread with one parser per page. Large documents may
benefit from a future worker/incremental service. Browser integration is verified on
Chromium; other browsers have not been tested here. Editor navigation is lexical
within the document, not a multi-file project symbol index. Existing Apache source
licenses are retained; new-material licenses, patent policy and external contributor
terms remain decisions for David/Questra before opening contributions or distribution.
