# Changelog

## 0.1.0 — working draft

The first working draft of the Open Survey Language. Nothing has been released,
so this entry describes the language as it is, not how it got here.

- **Language.** A survey is a `.osl` file of HCL blocks, one per element. The
  element kinds: `metadata`, `page`, `group` and `forEach` for structure;
  `scalar`, `radio`, `checkbox`, `rank`, `matrix`, `maxdiff`,
  `conjoint`, `recording` and `textHighlight` for answers; `display`,
  `choiceList`, `table`, `param` and `var` for content and
  data; `skip`, `quota`, `terminate` and `outcome` for routing and
  outcomes; `sample` and `cross` for research designs. See the
  [specification](spec/README.md).
- **Routing and data.** An `outcome` states its `disposition`, a reporting
  `label` and the translated closing `message`; every `terminate` names one as a
  reference (`outcome = underage`). A `skip` jumps forward to a later question or
  `display` named by reference (`to = Q9`). A `quota` holds `cell` blocks with a
  `when` and a required `limit`, an optional `overQuota` outcome, and outputs
  `<quota>.<cell>.full` and `<quota>.cells`. A `param` has a `type`, optional
  `choices` and `default`, and outputs `value`, `supplied` and `selected`. A `var`
  has one form, an `expression` with an optional, inferred `type`, and may hold a
  record. A `table` may declare its `columns`, against which every lookup is
  checked without opening the file.
- **Expressions.** HCL expressions with a fixed function library, typed element
  outputs (`value`, `selected`, `answered`, `presented` and element-specific
  members), `for` comprehensions and `${…}` piping in content. A survey names a
  file with `file("name")`. See the [expression reference](spec/expressions.md).
- **Content** is CommonMark Markdown with a small allowed set of inline HTML.
- **Annotations**: opaque, namespaced presentation data on every element.
- **Translations**: one source locale; translation files in the
  `osl-translations/0` format, one per target locale. The target locales are
  the locales that have any translation.
- **Verification.** A parser, a schema for every element, and a verifier that
  checks references, scope, types, reachability and design constraints, shared by
  the `osl-verify` CLI and both editors. A name the language does not have is
  reported as an unknown element, attribute or member.
- **Tooling.** `@questra-ai/osl` exposes the core, the host-neutral language
  service, a Monaco integration and a browser parser; a VS Code extension uses the
  same language service. Nothing is published to a registry or marketplace.
