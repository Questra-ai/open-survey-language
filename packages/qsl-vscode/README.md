# QSL editor extension

Local private-incubation tooling for QSL working draft 0.2.0. Provides shared-service
verification, snippets, reference completion, typed hover, outline and a verified
definition command. Supports .qsl files.

From the monorepo root, run npm ci, npm run package:vsix, then
`code --install-extension artifacts/qsl-0.2.0.vsix`. No marketplace publication is
performed. See the root README and spec for supported syntax and limitations.
Licenses for newly authored material remain pending. Imported language modules
retain Apache-2.0; bundled dependency notices apply.
