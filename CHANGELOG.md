# Changelog

## 0.1.0 — working draft

The first working draft of the Open Survey Language. Nothing has been released,
so this entry describes the language as it is, not how it got here.

- **Language.** A survey is a `.osl` file of HCL blocks, one per element. 26
  element kinds: `metadata`, `page`, `group` and `forEach` for structure;
  `scalar`, `oneOf`, `manyOf`, `orderOf`, `matrix`, `cardSort`, `maxdiffPick`,
  `conjointPick`, `videoResponse` and `textHighlight` for answers; `present`,
  `choiceList`, `table`, `receive`, `compute` and `function` for content and
  data; `goto`, `quota`, `terminate` and `terminationReason` for routing and
  outcomes; `sample` and `cross` for research designs. See the
  [specification](spec/README.md).
- **Expressions.** HCL expressions with a fixed function library, typed element
  outputs (`value`, `selected`, `answered`, `presented` and element-specific
  members), `for` comprehensions and `${…}` piping in content. A survey names a
  file with `file("name")`. See the [expression reference](spec/expressions.md).
- **Content** is CommonMark Markdown with a small allowed set of inline HTML.
- **Annotations**: opaque, namespaced presentation data on every element.
- **Translations**: one source locale, target locales declared in `metadata`,
  inline `translations` on any element, and translation files in the
  `osl-translations/0` format, one target locale each.
- **Verification.** A parser, a schema for every element, and a verifier that
  checks references, scope, types, reachability and design constraints, shared by
  the `osl-verify` CLI and both editors. A name the language does not have is
  reported as an unknown element, attribute or member.
- **Tooling.** `@questra-ai/osl` exposes the core, the host-neutral language
  service, a Monaco integration and a browser parser; a VS Code extension uses the
  same language service. Nothing is published to a registry or marketplace.
