# Initial private population audit

Scope: files selected for the initial QSL commit only; no previous Git history.

- Source selection is recorded in source-provenance.json and matches the stated
  independent teaching snapshot before adaptation. No product files were imported.
- Selected paths contain language/compiler/editor code, synthetic fixtures,
  specification/governance, build/test scripts, pinned registry dependency metadata
  and upstream license texts. No runtime/server/client/survey UI, AI programming
  knowledge, instruction libraries, customer examples, environment files or secrets
  are selected. Monaco is solely an editor demonstration.
- Reviewed source and filename inventory; pattern checks for private keys,
  credential/token forms, absolute local paths and product workspace references
  found no credentials or private product material. Language-token identifiers and
  documentation statements are expected benign matches. Pattern checks are not a
  universal guarantee against unknown secret formats.
- npm installation reported zero dependency vulnerabilities. All dependency URLs
  in the lockfile are public registry URLs or local monorepo workspaces. No local
  product dependency or credential-bearing URL is used.
- Registry runtime license files are retained in the VSIX. Upstream MPL and Go
  BSD license texts are included because the parser registry artifact omits them.
  Browser output carries Go/MPL and Monaco MIT/third-party notices.
- Build output, node_modules, test profiles, screenshots and VSIX are ignored.
  The initial remote must be private and have the same main commit as local HEAD.

No public release, npm publication, marketplace publication, license election,
patent commitment or external contribution agreement is part of this change.
