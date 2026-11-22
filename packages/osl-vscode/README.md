# Open Survey Language (OSL) editor extension

Editor support for `.osl` files, for OSL 0.1.0 (working draft):

- syntax colouring for every element type, comments, strings and literals;
- the verifier's diagnostics as you type, with their ranges;
- completion of element types (as snippets), each element's fields, the
  members an element exposes with their types, functions and `session` fields,
  and the annotation keys the specification defines;
- hover with each element's description and outputs, member types and field
  notes;
- outline, go to definition and find references within a file;
- **OSL: Show Verified Definition**, which opens the compiled survey.

From the repository root, run `npm ci`, `npm run package:vsix`, then
`code --install-extension artifacts/osl-0.1.0.vsix`. The extension is not
published to a marketplace. The specification in the repository's `spec/`
folder defines the language.

Licensed under the Apache License 2.0; see LICENSE. Bundled third-party
components keep their own licenses; see THIRD_PARTY_NOTICES.md.
