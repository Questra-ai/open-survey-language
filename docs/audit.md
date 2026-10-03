# Private population audit — 0.2 working draft

The initial 0.1 teaching import was replaced with an expressly authorized scoped
port of authoritative QSL language modules. `full-source-provenance.json` records
the source snapshot and original file hashes. Imported schema/parser/verifier/service
files retain Apache-2.0; new repository material remains license-decision pending.
Product and teaching checkouts were read-only, and the parallel OSP checkout was
not accessed for modifications. The authoritative language directories were clean
at snapshot `abc1b1decae20848ba615e8df18d5450b74d76b0`.

Reviewed source selection, import graph, filenames and synthetic fixtures. Excluded
AI glossary/digests, few-shot fixture material, private authoring guidance, customer
studies, API clients, orchestration, runtime/server/respondent UI and secrets. Tests
that depended on excluded fixtures were omitted or replaced. Resource descriptions
and syntax/function registries are language metadata, not an AI instruction library.
No product package dependency is retained.

Pattern scans of 241 tracked/new candidate paths found no private-key/token patterns,
absolute private workspace paths or prohibited content paths. Dependencies resolve
to public registries or local monorepo workspaces. Pattern scanning is evidence,
not a guarantee against every possible secret format. Source review is also required.
A clean installation reports zero dependency vulnerabilities after patching the
test runner. Bundles retain imported-source Apache and Acorn/Zod MIT notices, plus
parser MPL/Go and Monaco notices where applicable.

Build output, dependency trees, temporary editor profiles and VSIX files are ignored.
Only audited source and documentation are committed. Private visibility and remote
commit equality are checked after push. No public release, npm/marketplace publication,
new outbound license election, patent commitment or external contributor agreement
is authorized by this work.
