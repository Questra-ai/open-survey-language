# Security policy

Open Survey Language is a language specification with a parser, a verifier and
editor tooling (a CLI, a VS Code extension and a Monaco integration). It is not
a service: it runs on your machine, holds no data and makes no network requests
to conduct a survey.

## What counts as a security issue

- A crafted `.osl` document or translation file that causes code execution in
  the parser, verifier, CLI or an editor integration.
- Path traversal, or reading or writing files outside the requested inputs, in
  the loaders and the CLI.
- Denial of service in the parser or verifier: input that makes them hang,
  crash, or use unbounded memory or time.
- A compromised or malicious dependency, or a tampered build artifact such as
  the VSIX.

A wrong or missing diagnostic, a definition that verifies but should not, and
other language defects are ordinary bugs: open a public issue.

## Reporting

Report a vulnerability through GitHub's private vulnerability reporting on this
repository: **Security → Report a vulnerability** at
<https://github.com/Questra-ai/open-survey-language/security/advisories/new>.
Do not open a public issue for it.

Include the affected version or commit, a minimal input that reproduces the
problem, and the impact you expect.

## What to expect

This is a working draft maintained on a best-effort basis. There is no response
or fix-time guarantee and no bug bounty. Fixes land on `main`; there are no
supported release branches yet.
