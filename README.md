<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo/osl-reversed.svg">
    <img alt="Open Survey Language (OSL)" src="brand/logo/osl.svg" width="340">
  </picture>
</p>

<h3 align="center">One typed, readable language for defining surveys.<br>Mistakes show up as you write, not when a respondent reaches the page.</h3>

<p align="center"><b>Open source</b> · Apache-2.0 · working draft 0.1.0</p>

---

Every survey platform describes a questionnaire its own way: XML with embedded scripts, proprietary exports, spreadsheets that someone re-keys. The logic that matters most, piping answers forward, routing, screening, is usually checked only by running the survey and clicking through it.

**Open Survey Language (OSL)** is one declarative language for the whole definition. It covers the questions people answer, the data those answers produce, and the logic that connects them. It is built on [HCL2](https://github.com/hashicorp/hcl), and every element and answer is typed. Editors and verifiers can therefore check a survey's piping and logic before it is fielded.

## Why OSL

- **Catch mistakes while you write.** Answers and element outputs are typed, and those types carry through question text, conditions, calculations and dynamic choices. A broken reference becomes a precise diagnostic in your editor, not an error page in field.
- **Readable by people, compact for agents.** HCL's familiar blocks and concise expressions keep definitions short and reviewable. That same consistency is designed to let AI agents generate, check and revise surveys with less repetitive structure.
- **One language for advanced research.** Its element types cover adaptive questionnaires and complex routing, through screening and carry-forward, to repeated choice tasks, MaxDiff, conjoint, text highlighting, and giving each respondent balanced items or a version of a research design.
- **Headless by design.** OSL defines content, behavior and data independently of the respondent interface. Any platform can build its own experience while honoring the same contracts.
- **Built on a foundation, not from scratch.** OSL extends HCL, the configuration language behind Terraform, with survey-specific element types, output contracts and verification rules.
- **Tooling included.** A host-neutral language service provides diagnostics, completion, hover, symbols and navigation. It powers a VS Code extension and a Monaco integration from the same code.

## What it looks like

```hcl
outcome "inactive" {
  disposition = "screenOut"
}

radio "frequency" {
  prompt = "How often do you take part in local activities?"
  choices = [
    { value = "weekly", label = "Every week" },
    { value = "monthly", label = "Every month" },
    { value = "rarely", label = "Rarely" }
  ]
}

checkbox "activities" {
  prompt = "You said ${frequency.selected.label}. Which activities have you tried?"
  choices = [
    { value = "walking", label = "Walking" },
    { value = "cycling", label = "Cycling" },
    { value = "none", label = "None of these", exclusive = true }
  ]
}

terminate "noActivities" {
  when    = contains(activities.value, "none")
  outcome = inactive
}
```

Each block is an element with a type (`radio`) and a stable name (`frequency`). Its outputs are typed: `frequency.selected.label` is the chosen option's label. Mistype it as `${frequency.label}` and the verifier stops you, without anyone taking the survey:

```text
survey.osl:15:12: low: expression references "frequency.label" but radio does not expose ".label"
```

The VS Code and Monaco integrations run the same verification through the shared language service, so the mistake is flagged as you type.

## Status

OSL is open source under the [Apache License 2.0](LICENSE). The specification is a **working draft (0.1.0)**: the language and its tooling evolve together in this repository, and incompatible changes can still happen before 1.0. Its goal is an openly available specification and open-source tooling that any survey platform can adopt. Questra is the initial steward and VS Code publisher; see [governance](GOVERNANCE.md).

This repository holds the whole language, with its
[specification](spec/README.md): the 33 element types, expressions, pages,
routing and research designs. The specification and its implementation change
in the same pull request; [governance](GOVERNANCE.md) and
[contributing](CONTRIBUTING.md) define acceptance and release policy, and
[releasing](docs/releasing.md) how releases and nightly builds are published.

## Read the specification

Start with the [specification overview](spec/README.md) for the language's
goals, its HCL foundation and how types carry through a survey. Continue with:

- [Shared language rules](spec/language.md): names, outputs, expressions, files, content, choices, typed inputs, grids, pages and order, routing, annotations and translations.
- [Element reference](spec/README.md#supported-element-types): a page for each element type, with its fields, outputs and an example.
- [Survey examples](spec/examples.md): complete surveys for screening, carry-forward, pages, shared choices, grids, recordings, MaxDiff, conjoint, text highlighting, annotations and translations.
- [Writing OSL](spec/authoring.md): how to write the shortest correct definition, by hand or by tool.
- [Governance and status](spec/README.md#governance-and-status): the working draft, conformance and change process.

## Architecture

| Location                        | Responsibility                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------------ |
| `spec/`                         | Normative working draft, generated field catalog, diagnostic catalog                 |
| `docs/`                         | Contributor documentation                                                            |
| `examples/`                     | Complete synthetic surveys                                                           |
| `packages/osl-core`             | Schema, portable verification, expression/content checking; Node HCL facade          |
| `packages/osl-language-service` | Host-neutral diagnostics, completion, hover, symbols and navigation; injected parser |
| `packages/osl-browser-parser`   | Browser adapter for the pinned HCL Go/WASM parser                                    |
| `packages/osl-cli`              | File input and verifier exit codes                                                   |
| `packages/osl-vscode`           | Thin VS Code extension using the shared service                                      |
| `packages/osl-monaco`           | Monaco providers and marker lifecycle using the same service                         |
| `examples/monaco`               | Local editor demonstration; no respondent application                                |
| `tests`, `fixtures`             | Conformance, shared editor goldens and native integration checks                     |
| `dist/` (built, not committed)  | Root package surface for a pinned git dependency: core, service, editor entries, CLI |
| `brand/`                        | The OSL logo and the script that builds it                                           |

The service is a library, not an LSP transport. It has no editor imports or Node
filesystem dependency. Both adapters call `createLanguageService(parser)`.
The browser uses the same parser WASM and verifier as Node through a separate
loader. OSP is an independent sibling: [Open Survey Protocol](https://github.com/Questra-ai/open-survey-protocol).
OSL does not import OSP or specify its HTTP/session protocol.

## Local workflow

Use Node 22 LTS (22.13+) or Node 24+ and npm. No credentials are needed.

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
are supported; `--translations file.translations.json` checks translation files
with a definition, and `--print program|hcl` writes the compiled definition. The verifier admits whole definitions; it is not a survey server.

```sh
npx playwright install chromium
npm run test:browser
npm run test:vscode
npm run package:vsix
npm run test:vsix
code --install-extension artifacts/osl-0.1.0.vsix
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
it does not import Node modules or grant filesystem access. An application
that installs the root package uses its editor entries instead; see
[Monaco in a web application](#monaco-in-a-web-application).

## Use as a pinned git dependency

OSL is not yet published to a package registry. A project consumes it as a git
dependency, ideally pinned to a commit:

```sh
npm install github:Questra-ai/open-survey-language#<commit-sha>
```

```json
{
  "dependencies": {
    "@questra-ai/osl": "github:Questra-ai/open-survey-language#<commit-sha>"
  }
}
```

The packages are scoped `@questra-ai/*` to match GitHub's package registry
rules, but nothing is published yet.

npm clones that commit, installs its build tools and runs the root `prepare`
script, which builds only the package surface in `dist/` (Node ESM bundles and
`.d.ts` declarations, the Monaco adapter, the browser parser and its
WebAssembly). It does not build the demo or the VS Code extension, or download
browsers or VS Code. Installing with `--ignore-scripts` skips that build.

```ts
import {
  compileHcl,
  ProgramSchema,
  verifyProgram,
  serializeProgramToHcl,
  createTranslationIndex,
  referencedFiles,
  parseHcl,
} from "@questra-ai/osl/core";
import { createLanguageService } from "@questra-ai/osl/language-service";

const compiled = await compileHcl(source); // { program?, error? }
const program = ProgramSchema.parse(compiled.program); // normalized program
const result = verifyProgram(program); // confidence counts and triage by path
const hcl = serializeProgramToHcl(program); // canonical HCL
// Translations: per-locale report and localized text with fallback information.
const translations = createTranslationIndex(program, translationFiles);
translations.report().locales.fr?.missing;
translations.resolve("frequency", "prompt", "fr");
// Files: every name the definition refers to with file("…"), and where.
const { files, findings } = referencedFiles(program, translationFiles);
// Diagnostics with source positions, as the CLI and editors report them:
const { diagnostics } =
  await createLanguageService(parseHcl).diagnostics(source);
```

| Entry                              | Contents                                                        |
| ---------------------------------- | --------------------------------------------------------------- |
| `@questra-ai/osl/core`             | Schema, HCL compiler, verifier, serializer, expression tooling  |
| `@questra-ai/osl/language-service` | Diagnostics with ranges, completion, hover, symbols, navigation |
| `@questra-ai/osl/monaco`           | `registerOsl(monaco, parser)`: the Monaco language adapter      |
| `@questra-ai/osl/browser-parser`   | `createBrowserParser(wasm)`: the HCL parser for a browser       |
| `…/browser-parser/parser.wasm.gz`  | The parser WebAssembly (gzip), to serve from your own origin    |
| `osl-verify` (bin)                 | The verifier CLI                                                |

The package is ESM only and needs Node 22.13+ or 24+ (the editor entries run
in a browser). Its runtime dependencies
are `@cdktf/hcl2json` (the pinned HCL parser, loaded as WASM on first use),
`acorn` and `zod`. The manifest is marked `private` only so that it is not
published to a registry by accident; the code is licensed under Apache-2.0.
`npm run build:package` rebuilds the surface in a checkout.

### Monaco in a web application

`@questra-ai/osl/monaco` registers the `osl` language on a Monaco instance the
application supplies (`monaco-editor` is an optional peer dependency, tested
with 0.52): syntax colouring, bracket and comment configuration, live
diagnostics as markers, completion, hover, go to definition and find
references, all from the same language service as the CLI. It imports
`@questra-ai/osl/language-service` rather than carrying a second copy.

`@questra-ai/osl/browser-parser` is the HCL parser for a browser. The entry
loads the parser's Go runtime shim itself; the application serves the parser
WebAssembly from its own origin and passes its URL (or its bytes). The file is
shipped gzip-compressed (1.7 MB; 6.5 MB inflated) and is inflated in the
browser when the server has not already done so. With a bundler that turns an
asset import into a URL (Vite shown):

```ts
import * as monaco from "monaco-editor";
import { createBrowserParser } from "@questra-ai/osl/browser-parser";
import parserUrl from "@questra-ai/osl/browser-parser/parser.wasm.gz?url";
import { OSL_LANGUAGE_ID, registerOsl } from "@questra-ai/osl/monaco";

const parser = await createBrowserParser(parserUrl);
const osl = registerOsl(monaco, parser); // once per Monaco instance
const model = monaco.editor.createModel(source, OSL_LANGUAGE_ID);
monaco.editor.create(element, { model });
// osl.check(model) re-runs diagnostics; osl.dispose() on teardown.
```

Nothing is fetched from another origin and nothing is evaluated from a string,
so a strict Content-Security-Policy needs only `'wasm-unsafe-eval'` in
`script-src` for the parser. The Go shim defines the globals `Go`, `fs` and
`process` (browser stubs with no filesystem or process access) where it runs,
and there is one parser instance per page or worker. An application that wants
neither the globals nor the parse on its main thread can import
`@questra-ai/osl/browser-parser` inside a Web Worker and pass `registerOsl` a
parser function that posts the source to it: a parser is any
`(filename, source) => Promise<unknown>`.

See [third-party notices](THIRD_PARTY_NOTICES.md) for bundled components.

Contributor documentation is in [`docs/`](docs/): how the
[verifier and the checks](docs/verification.md) work, how to
[add or change an element](docs/adding-resources.md), and how the tooling
implements [translations](docs/translations.md) and
[annotations](docs/annotations.md).

## Inspiration

OSL was partly inspired by the gaps in existing survey-authoring languages and
tools: platform-specific XML with embedded scripts, and proprietary export
formats, such as those of Decipher and Qualtrics. Those formats are tied to one
platform, mix content with presentation and procedural code, and are hard to
check before a survey is fielded. OSL takes a different approach: one
declarative, typed, platform-neutral definition. See [inspiration](docs/inspiration.md).

OSL is an independent project. It is not affiliated with, endorsed by or
compatible with those products, and it does not read or write their formats.
Decipher and Qualtrics are trademarks of their respective owners.

## Contributing, conduct and security

Contributions are welcome under the [contribution rules](CONTRIBUTING.md) and the
[code of conduct](CODE_OF_CONDUCT.md). Report vulnerabilities as described in the
[security policy](SECURITY.md).

## License

Copyright 2025-2026 Questra AI. Licensed under the [Apache License, Version 2.0](LICENSE);
see [NOTICE](NOTICE). Third-party components keep their own licenses, listed in
[third-party notices](THIRD_PARTY_NOTICES.md).

## Brand

The logo is built from Questra's own logo outlines, so OSL reads as a sibling of
the Questra mark: a radio-button O with form rows, in an accent of Questra coral
shifted toward magenta. Files, colours and construction are in
[brand/README.md](brand/README.md).
