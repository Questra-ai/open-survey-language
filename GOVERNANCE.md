# Governance

Questra is the initial steward and release authority of this open-source project.
No independent committee or foundation currently governs this repository.
The long-term intent is independent governance through a committee or foundation;
its membership, charter and transfer of authority require a future explicit decision.

`main` is the accepted working draft. Every change is a pull request, and the
pull request is where it is discussed. A PR must explain the problem, precise
language effect, compatibility impact and tests.
Questra reviews and accepts changes. Discussion and revisions occur on the PR.
A declined or deferred change remains unaccepted even if its code is available.

Spec and packages start together at 0.1.0, the first released snapshot.
Steward-approved `vMAJOR.MINOR.PATCH` tags identify
immutable released snapshots of specification and matching tooling. Before 1.0,
incompatible dialect/API changes increment minor; compatible fixes increment patch.
The release notes must call out every acceptance, diagnostic or answer-shape change.

Release criteria: all conformance tests and editor cases pass; generated catalogs
match source; type/lint/build pass; real browser and source/packaged VS Code tests
pass; dependency/secret review is recorded; release notes and versions align.
The project is licensed under Apache-2.0 and contributions are accepted under the
same license; see [contributing](CONTRIBUTING.md). The steward must separately
authorize any release, npm publishing or marketplace publishing. A release is
authorized by the steward pushing its `vX.Y.Z` tag: CI then verifies that commit,
publishes the GitHub release with its artifacts, and publishes the package to
npm. CI also publishes an unstable `nightly` pre-release of `main` on GitHub
only, which is not a released snapshot. CI never publishes to a marketplace. See
[releasing](docs/releasing.md).
