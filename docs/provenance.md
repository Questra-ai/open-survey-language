# Provenance and boundaries

The initial language source was extracted from the independent `qsl-video-series`
teaching project. Its `osp-code-2026-10-03` snapshot is commit
`97561459a0fe4ce9c382aa56a3056592354b5682`; the checkout HEAD at inspection was
`208c9698bc2470e80473deb13c66a240dcc0c02a` with unrelated ongoing OSP work.
Every imported compiler, service and extension source file matched the newer
snapshot before QSL-specific adapter edits. `source-provenance.json` records those
initial file hashes. Formatting and subsequent edits intentionally change hashes.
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
