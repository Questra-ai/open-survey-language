<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo/osl-reversed.svg">
    <img alt="Open Survey Language (OSL)" src="brand/logo/osl.svg" width="340">
  </picture>
</p>

<h3 align="center">One typed, readable language for defining surveys.<br>Mistakes show up as you write, not when a respondent reaches the page.</h3>

<p align="center"><b>Private incubation</b> · working draft 0.2.0 · license decision pending</p>

---

Every survey platform describes a questionnaire its own way: XML with embedded scripts, proprietary exports, spreadsheets that someone re-keys. The logic that matters most, piping answers forward, routing, screening, is usually checked only by running the survey and clicking through it.

**Open Survey Language (OSL)** is one declarative language for the whole definition. It covers the questions people answer, the data those answers produce, and the logic that connects them. It is built on [HCL2](https://github.com/hashicorp/hcl), and every element and answer is typed. Editors and verifiers can therefore check a survey's piping and logic before it is fielded.

## Why OSL

- **Catch mistakes while you write.** Answers and element outputs are typed, and those types carry through question text, conditions, calculations and dynamic choices. A broken reference becomes a precise diagnostic in your editor, not an error page in field.
- **Readable by people, compact for agents.** HCL's familiar blocks and concise expressions keep definitions short and reviewable. That same consistency is designed to let AI agents generate, check and revise surveys with less repetitive structure.
- **One language for advanced research.** Its 30 element types cover adaptive questionnaires and complex routing, through screening and carry-forward, to repeated choice tasks, MaxDiff, conjoint, cross designs and sample assignment.
- **Headless by design.** OSL defines content, behavior and data independently of the respondent interface. Any platform can build its own experience while honoring the same contracts.
- **Built on a foundation, not from scratch.** OSL extends HCL, the configuration language behind Terraform, with survey-specific element types, output contracts and verification rules.
- **Tooling included.** A host-neutral language service provides diagnostics, completion, hover, symbols and navigation. It powers a VS Code extension and a Monaco integration from the same code.

## What it looks like

```hcl
terminationReason "inactive" {
  disposition = "screenOut"
}

oneOf "frequency" {
  prompt = "How often do you take part in local activities?"
  choices = [
    { value = "weekly", label = "Every week" },
    { value = "monthly", label = "Every month" },
    { value = "rarely", label = "Rarely" }
  ]
}

manyOf "activities" {
  prompt = "You said ${frequency.selected.label}. Which activities have you tried?"
  choices = [
    { value = "walking", label = "Walking" },
    { value = "cycling", label = "Cycling" },
    { value = "none", label = "None of these", exclusive = true }
  ]
}

terminate "noActivities" {
  when = contains(activities.value, "none")
  code = "inactive"
}
```

Each block is an element with a type (`oneOf`) and a stable name (`frequency`). Its outputs are typed: `frequency.selected.label` is the chosen option's label. Mistype it as `${frequency.label}` and the verifier stops you, without anyone taking the survey:

```text
survey.osl:15:12: low: expression references "frequency.label" but oneOf does not expose ".label"
```

The VS Code and Monaco integrations run the same verification through the shared language service, so the mistake is flagged as you type.

## Status

OSL is in **private incubation**. The specification is a working draft (0.2.0), and the language and its tooling evolve together in this repository. Its goal is an openly available specification and open-source tooling that any survey platform can adopt. Licensing, patent and contribution terms are **not yet decided**; see [license status](LICENSE-PENDING.md) and [governance](GOVERNANCE.md). Questra is the initial steward and VS Code publisher.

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
| `dist/` (built, not committed)  | Root package surface for a pinned git dependency: `core`, `language-service`, CLI    |
| `brand/`                        | The OSL logo and the script that builds it                                           |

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
are supported; `--translations file.translations.json` checks translation files
with a definition, and `--print program|hcl` writes the compiled definition. The verifier admits whole definitions; it is not a survey server.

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

## Use as a pinned git dependency

OSL is not published to a registry. During private incubation an authorized
project consumes it as a git dependency pinned to a commit:

```json
{
  "dependencies": {
    "open-survey-language": "git+ssh://git@github.com/Questra-ai/open-survey-language.git#<commit-sha>"
  }
}
```

npm clones that commit, installs its build tools and runs the root `prepare`
script, which builds only the package surface in `dist/` (Node ESM bundles and
`.d.ts` declarations). It does not build the editors or download browsers or
VS Code. Installing with `--ignore-scripts` skips that build.

```ts
import {
  compileHcl,
  ProgramSchema,
  verifyProgram,
  serializeProgramToHcl,
  createTranslationIndex,
  parseHcl,
} from "open-survey-language/core";
import { createLanguageService } from "open-survey-language/language-service";

const compiled = await compileHcl(source); // { program?, error? }
const program = ProgramSchema.parse(compiled.program); // normalized program
const result = verifyProgram(program); // confidence counts and triage by path
const hcl = serializeProgramToHcl(program); // canonical HCL
// Translations: per-locale report and localized text with fallback information.
const translations = createTranslationIndex(program, translationFiles);
translations.report().locales.fr?.missing;
translations.resolve("frequency", "prompt", "fr");
// Diagnostics with source positions, as the CLI and editors report them:
const { diagnostics } =
  await createLanguageService(parseHcl).diagnostics(source);
```

| Entry                                   | Contents                                                        |
| --------------------------------------- | --------------------------------------------------------------- |
| `open-survey-language/core`             | Schema, HCL compiler, verifier, serializer, expression tooling  |
| `open-survey-language/language-service` | Diagnostics with ranges, completion, hover, symbols, navigation |
| `osl-verify` (bin)                      | The verifier CLI                                                |

The package is ESM only and needs Node 22.13+ or 24+. Its runtime dependencies
are `@cdktf/hcl2json` (the pinned HCL parser, loaded as WASM on first use),
`acorn` and `zod`. The manifest stays `private` and `UNLICENSED`: this is
packaging for authorized private consumption, not publication, and it grants no
license. `npm run build:package` rebuilds the surface in a checkout.

See [verification](docs/verification.md), [provenance](docs/provenance.md),
[third-party notices](THIRD_PARTY_NOTICES.md) and [license status](LICENSE-PENDING.md).

See [declared pages](docs/pages.md) for native page references and placement migration,
[annotations](docs/annotations.md) for opaque key-value annotations and their
relationship to presentation tags, and [translations](docs/translations.md) for
source and target locales, inline translations and translation files.

## Migrating from Questra Survey Language (QSL)

The alpha rename from Questra Survey Language is a breaking tooling change:
rename `.qsl` files to `.osl`, use `@osl/*` packages and `osl-verify`, and update
editor integrations to the `osl` language ID and `registerOsl` Monaco API.
Package directories now use `packages/osl-*`; VS Code uses `questra.osl`,
the `osl.showProgram` command and `OSL_*` test environment variables.
The prior extension and package/API aliases are not supported.

Copyright notices, historical provenance and Questra-specific asset URI contracts
retain their original identities. Repository links still point to the current
GitHub location. The name “Open Survey Language” does not change the pending
license status.

## Brand

The logo is built from Questra's own logo outlines, so OSL reads as a sibling of
the Questra mark: a radio-button O with form rows, in an accent of Questra coral
shifted toward magenta. Files, colours and construction are in
[brand/README.md](brand/README.md).
