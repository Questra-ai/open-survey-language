# Provenance and boundaries

The initial language source was extracted from the independent `qsl-video-series`
teaching project. Its `osp-code-2026-10-03` snapshot is commit
`97561459a0fe4ce9c382aa56a3056592354b5682`; the checkout HEAD at inspection was
`208c9698bc2470e80473deb13c66a240dcc0c02a` with unrelated ongoing OSP work.
Every imported compiler, service and extension source file matched the newer
snapshot before OSL-specific adapter edits. `source-provenance.json` records those
initial file hashes. Formatting and subsequent edits intentionally change hashes.
The initial snapshot's `source-provenance.json` paths retain their historical
`qsl-*` names. Current destinations in `full-source-provenance.json` use `osl-*`
after the Open Survey Language rename; original source paths and hashes are unchanged.
The original Git history is not imported. Attribution remains Questra's teaching
implementation; no upstream license for that authored code was assumed.

Only compiler/schema/service/extension source and synthetic language fixtures/tests
were selected. No runtime, HTTP server, respondent client/UI, prompts, AI knowledge,
customer data, secrets or proprietary product implementation was copied. No product
checkout changes or OSP checkout changes were made by this task. The separate
browser parser loader, Monaco adapter/demo, CLI and governance/spec files were
written for this repository. Third-party registry dependencies remain separately
licensed. The browser uses the unmodified Go shim and identical decompressed WASM
from the pinned parser package, not a new incomplete HCL grammar.

## Full language replacement in 0.2.0

The 0.1 teaching core is superseded by a scoped port of the authoritative language
schema/parser/verifier and editor service at commit
`abc1b1decae20848ba615e8df18d5450b74d76b0`. The earlier "no product implementation"
statement describes the initial 0.1 import only. The user explicitly authorized
this targeted language port. `full-source-provenance.json` records selected source
paths and original hashes; adapted file hashes intentionally differ.

Adaptations: parser injection replaces the Node-only parser import; independently
authored minimal structural editor contracts replace the application dependency;
package imports are local; schema-derived fields fix source editor drift; resource
members come from the shared registry; the stale cross assignment description was
corrected to use tasksPerVersion/conceptsPerTask; adapters translate ranges and APIs. Tests
that imported AI examples or customer fixtures were omitted or replaced by synthetic
inputs. Parser/serializer test cases that do not use those fixtures were retained.
New CLI, browser loader, Monaco adapter, fixtures and spec/governance remain authored
for this repository. Existing Apache-2.0 source licenses are retained. No AI glossary,
few-shot examples, vendor guidance, customer studies, product runtime, API clients,
secrets or knowledge package was included. All upstream checkouts remained read-only.
