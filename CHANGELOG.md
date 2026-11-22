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
- **Expressions.** HCL expressions with a fixed function library, typed element
  outputs (`value`, `selected`, `answered`, `presented` and element-specific
  members), `for` comprehensions and `${…}` piping in content. A survey names a
  file with `file("name")`. See the [expression reference](spec/expressions.md).
- **Choices.** On `radio`, `checkbox` and `rank`, `choices` is a literal list or
  any expression that produces one (`brands.choices`, `Q1.selected`,
  `concat(Q7.shown, [ … ])`). A list holds choices and groups
  (`{ key, label, order, choices }`); a choice may be `locked`, conditional
  (`when`), carry an `otherSpecify` write-in or end the survey under an
  `outcome` (`terminate = { outcome = x }`). `order` is `shuffle`,
  `alphabetical`, `rotate` or `flip`, and a group has its own. Each element
  outputs `value`, `selected` (`{ value, label, otherText }`), `choices`, `shown`,
  `answered` and `presented`.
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
