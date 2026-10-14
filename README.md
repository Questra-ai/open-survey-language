# Open Survey Language (OSL)

Open Survey Language (OSL) is a declarative survey language built on HCL2. It connects typed questions,
answers, content and research designs through checked expressions and dependencies.
This repository contains its specification, verification utilities and shared editor tooling.
**Private incubation · working draft 0.2.0 · license decision pending.**

The alpha rename from Questra Survey Language is a breaking tooling change:
rename `.qsl` files to `.osl`, use `@osl/*` packages and `osl-verify`, and update
editor integrations to the `osl` language ID and `registerOsl` Monaco API.
Package directories now use `packages/osl-*`; VS Code uses `questra.osl`,
the `osl.showProgram` command and `OSL_*` test environment variables.
The prior extension and package/API aliases are not supported.

Questra remains the initial steward and VS Code publisher. Copyright notices,
historical provenance and Questra-specific asset URI contracts retain their
original identities. Repository links still point to the current GitHub location.
The name “Open Survey Language” does not change the pending license status.

This repository contains the full current OSL language: all 30 resource kinds,
including cross designs, sample assignment, expressions, functions and composition.
The authoritative language modules are maintained here alongside the
[specification](spec/README.md). It supersedes the initial teaching dialect.
Specification and implementations evolve in the same PR; [governance](GOVERNANCE.md)
and [contributing](CONTRIBUTING.md) define acceptance and release policy.

## Read the specification

Start with the [specification overview](spec/README.md) for the language’s goals,
HCL foundation and end-to-end type-safety model. Continue with:

- [Shared language machinery](spec/language.md): identities, input/output contracts, piping, expressions and composition.
- [Element reference](spec/README.md#supported-element-types): a dedicated page for each of the 30 supported types.
- [Survey examples](spec/examples.md): common combinations for screening, carry-forward, feedback, MaxDiff and conjoint.
- [Governance and status](spec/README.md#governance-and-status): the working draft, conformance and change process.

## Architecture

| Location                        | Responsibility                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------------ |
| `spec/`                         | Normative working draft, generated field catalog, diagnostic catalog                 |
| `packages/osl-core`             | Schema, portable verification, expression/content checking; Node HCL facade          |
| `packages/osl-language-service` | Host-neutral diagnostics, completion, hover, symbols and navigation; injected parser |
| `packages/osl-browser-parser`   | Browser adapter for the pinned HCL Go/WASM parser                                    |
| `packages/osl-cli`              | File input and verifier exit codes                                                   |
| `packages/osl-vscode`           | Thin VS Code extension using the shared service                                      |
| `packages/osl-monaco`           | Monaco providers and marker lifecycle using the same service                         |
| `examples/monaco`               | Local editor demonstration; no respondent application                                |
| `tests`, `fixtures`             | Conformance, shared editor goldens and native integration checks                     |

The service is a library, not an LSP transport. It has no editor imports or Node
filesystem dependency. Both adapters call `createLanguageService(parser)`.
The browser uses the same parser WASM and verifier as Node through a separate
loader. OSP is an independent sibling: [Open Survey Protocol](https://github.com/Questra-ai/open-survey-protocol).
OSL does not import OSP or specify its HTTP/session protocol.

## Local workflow

Use Node 22 LTS (22.13+) or Node 24+ and npm. No credentials or product checkout are needed.

```sh
npm ci
npm run check
npm test
npm run spec:check
npm run lint
npm run verify -- --json examples/recording.osl
npm run demo:monaco
# Open http://127.0.0.1:4178/monaco/
```

`npm test` builds all packages and the real browser bundle first. CLI exit codes:
0 valid, 1 language diagnostics, 2 usage/I/O failure. Multiple files and `--json`
are supported. The verifier admits whole definitions; it is not a survey server.

```sh
npx playwright install chromium
npm run test:browser
npm run test:vscode
npm run package:vsix
npm run test:vsix
code --install-extension artifacts/osl-0.2.0.vsix
```

VS Code tests default to the macOS application path; elsewhere set
`OSL_VSCODE_BINARY` to the VS Code executable. Linux GUI tests need a display
(e.g. `xvfb-run`). Both modes use isolated temporary profiles; packaged tests
extract the VSIX outside the repository. Installation is local only. Open a
`.osl` file and use **OSL: Show Verified Definition**.

The Monaco demo serves local assets only. Its worker and parser WASM are built
locally. Integration requires loading `wasm_exec.js`, then creating the browser
parser and passing it to `registerOsl(monaco, parser)`; see the runnable example.
Use one registration per Monaco instance, and call its `dispose()` on teardown.
The pinned Go shim provides browser stubs for Go's filesystem/process interface;
it does not import Node modules or grant filesystem access.

See [verification](docs/verification.md), [provenance](docs/provenance.md),
[third-party notices](THIRD_PARTY_NOTICES.md) and [license status](LICENSE-PENDING.md).

See [declared pages](docs/pages.md) for native page references and placement migration.
