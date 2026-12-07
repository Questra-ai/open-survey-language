# OSL repository boundaries

Keep normative OSL semantics in osl-core; keep editor features in the host-neutral
osl-language-service. VS Code and Monaco adapters translate editor APIs only.
Browser imports must not pull in Node loaders or VS Code. No prompts, customer
fixtures, secrets, unrelated product code, or survey runtime/server/UI here.
Do not name survey vendors or their formats in code, tests, fixtures or the spec.
Use synthetic fixtures. See CONTRIBUTING.md for the matching-change PR rule.
Run check, lint, test, spec:check, test:browser, test:vscode, package:vsix and
test:vsix for releases. Never publish to npm or to a marketplace, and never create
a release or push a `v*` tag, without explicit authorization (docs/releasing.md). The repository is open source under
Apache-2.0; contributions are accepted under the same license (no CLA).
