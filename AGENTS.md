# QSL repository boundaries

Keep normative QSL semantics in qsl-core; keep editor features in the host-neutral
qsl-language-service. VS Code and Monaco adapters translate editor APIs only.
Browser imports must not pull in Node loaders or VS Code. Only audited language schema/parser/verifier/service modules may be ported from
the authoritative source. No AI knowledge, prompts, customer fixtures, secrets,
unrelated product code, or survey runtime/server/UI here.
Use synthetic fixtures. See CONTRIBUTING.md for the matching-change PR rule.
Run check, lint, test, spec:check, test:browser, test:vscode, package:vsix and
test:vsix for releases. Never publish publicly, to npm or to a marketplace without
explicit authorization. Private incubation: licensing/contribution terms pending.
