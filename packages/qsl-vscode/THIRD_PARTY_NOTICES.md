# Third-party components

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
These notices do not select a license for newly authored repository material.

The browser demonstration also uses:

- monaco-editor 0.52.2 — Microsoft Corporation; MIT. Its license and third-party
  notices are retained in the installed registry package and copied into build output.
- Go wasm_exec.js — The Go Authors; BSD-3-Clause; copied unmodified from the
  pinned parser package. See https://go.dev/LICENSE and the bundled license notice.

Development dependencies are pinned by package-lock.json. Their licenses remain
in node_modules; they are not relicensed by this repository. Build artifacts are
local and ignored. Source dependencies are available from their upstream projects.

The scoped authoritative language modules in `packages/qsl-core/src` and
`packages/qsl-language-service/src` retain their existing Apache-2.0 license.
See the package LICENSE files and `docs/full-source-provenance.json` for origin.
The independent adapter/facade modifications are identified in provenance.

Bundled core runtime dependencies additionally include Acorn 8.15.0 (MIT,
https://github.com/acornjs/acorn) and Zod 4.4.3 (MIT,
https://github.com/colinhacks/zod). Their license texts are copied to browser
and VSIX notices alongside the imported source's Apache license.
