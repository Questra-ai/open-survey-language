# Third-party components

Open Survey Language itself is licensed under the Apache License 2.0 (see
LICENSE and NOTICE). The components below are not part of that grant: each
keeps its own license and notices.

The VSIX bundles unmodified registry files from these runtime dependencies:

- @cdktf/hcl2json 0.21.0 — HashiCorp, Inc.; MPL-2.0.
  Source: https://github.com/hashicorp/terraform-cdk/tree/v0.21.0/packages/%40cdktf/hcl2json
  License: https://www.mozilla.org/en-US/MPL/2.0/
  The package includes a Go/WASM wrapper and its embedded dependencies; retain all
  copyright notices in the bundled files. Source/build information is at that URL.
- fs-extra 11.3.0 — MIT; https://github.com/jprichardson/node-fs-extra
- graceful-fs — ISC; https://github.com/isaacs/node-graceful-fs
- jsonfile — MIT; https://github.com/jprichardson/node-jsonfile
- universalify — MIT; https://github.com/RyanZim/universalify

Exact transitive versions and their license files are included in dist/node_modules.
The workspace package-lock.json pins the complete dependency graph.

The browser demonstration also uses:

- monaco-editor 0.52.2 — Microsoft Corporation; MIT. Its license and third-party
  notices are retained in the installed registry package and copied into build output.
- Go wasm_exec.js — The Go Authors; BSD-3-Clause; copied unmodified from the
  pinned parser package. See https://go.dev/LICENSE and the bundled license notice.

The built root package (`dist/`, not committed) additionally carries two files
copied unmodified from @cdktf/hcl2json 0.21.0 for the browser parser entry:
`parser.wasm.gz` (the package's `main.wasm.gz`; MPL-2.0, source at the URL
above) and `wasm_exec.js` (The Go Authors; BSD-3-Clause). An application that
serves them redistributes them under those licenses. monaco-editor is an
optional peer dependency of the root package and is not bundled into it.

Development dependencies are pinned by package-lock.json. Their licenses remain
in node_modules; they are not relicensed by this repository. Build artifacts are
local and ignored. Source dependencies are available from their upstream projects.

Bundled core runtime dependencies additionally include Acorn 8.15.0 (MIT,
https://github.com/acornjs/acorn) and Zod 4.4.3 (MIT,
https://github.com/colinhacks/zod). Their license texts are copied to browser
and VSIX notices alongside the project's own Apache-2.0 license and NOTICE.
