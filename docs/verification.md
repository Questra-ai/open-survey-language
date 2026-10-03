# Initial verification evidence

Verified locally on 2026-10-03 with Node 23.10.0 (supported floor 22.13), TypeScript
5.9.3, VS Code 1.112.0, and Playwright Chromium 153.0.8010.12.

- `npm run check`: passes strict TypeScript checks.
- `npm run lint`: passes Prettier checks.
- `npm test`: 26 passing compiler, type/reference, shared-service, whole-definition,
  public-example and CLI tests. No skipped tests.
- `npm run spec:check`: generated field/diagnostic catalogs match implementation.
- Build: all six packages and the actual Monaco browser app build. Browser input
  graph contains no VS Code, Node HCL loader or Node built-in imports.
- `npm run test:browser`: actual local Monaco and Go/WASM parser load; shared
  completion/hover goldens match; Node/browser diagnostics match; invalid edits
  publish markers and repairs clear them; registered suggestion widget inserts
  a snippet and registered hover widget displays its answer shape. No page errors.
- `npm run test:vscode`: 21 checks pass in an isolated native Extension Host.
- `npm run package:vsix` and `npm run test:vsix`: local VSIX contains its HCL parser,
  registry runtime dependencies and license notices; all 21 checks pass after
  extraction to a temporary directory outside the repository.

Local ignored artifacts contain full source/VSIX JSON reports, browser report,
browser bundle input graph, screenshot and installable VSIX. The browser screenshot
was visually inspected: editor, inserted manyOf snippet, typed hover and status
are legible with no layout overlap. Artifacts are intentionally not Git source.
CI runs the same checks on Linux; initial remote CI outcome is tracked separately
and is not implied by these local results.

## Scope and known gaps

The core verifier models bounded dependent answer paths; this repository does not
include a respondent server/runtime, OSP transport, or a full proprietary QSL
implementation. Browser verification covers Chromium on this machine, not every
browser. Browser WASM currently runs on the main thread; the deterministic limits
bound admission work, but a worker-based service may be appropriate for larger
editor integrations. There is no LSP transport, incremental parsing, or Monaco
syntax-coloring grammar yet; shared completions/hover/diagnostics are implemented.
The Go loader uses one parser instance per page. Public distribution, contributor
terms and specification/code/patent licensing remain undecided.
