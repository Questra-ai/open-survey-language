# Governance

Questra is the initial steward and release authority of this open-source project.
No independent committee or foundation currently governs this repository.
The long-term intent is independent governance through a committee or foundation;
its membership, charter and transfer of authority require a future explicit decision.

`main` is the accepted working draft. Changes are proposed directly as pull
requests; there is no separate proposals process or proposals directory. A PR
must explain the problem, precise language effect, compatibility impact and tests.
Questra reviews and accepts changes. Discussion and revisions occur on the PR.
A declined or deferred change remains unaccepted even if its code is available.

Spec and packages start together at 0.2.0. No released snapshot has been declared
yet. Future steward-approved `vMAJOR.MINOR.PATCH` tags identify
immutable released snapshots of specification and matching tooling. Before 1.0,
incompatible dialect/API changes increment minor; compatible fixes increment patch.
The release notes must call out every acceptance, diagnostic or answer-shape change.

Release criteria: all conformance and editor goldens pass; generated catalogs
match source; type/lint/build pass; real browser and source/packaged VS Code tests
pass; dependency/secret review is recorded; migration notes and versions align.
The project is licensed under Apache-2.0 and contributions are accepted under the
same license; see [contributing](CONTRIBUTING.md). The steward must separately
authorize any release, npm publishing or marketplace publishing. CI does none of
those actions.
