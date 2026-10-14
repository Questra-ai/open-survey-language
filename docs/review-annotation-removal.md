# Reviewer annotation removal

`contested` and the public `ContestedAnnotation`/`ContestedAnnotations` schemas and
types are removed from OSL. Alternate wording, interpretation candidates and review
reasons are not survey logic. No replacement annotation field is introduced.

Delete resource-level `contested = { ... }` blocks. The HCL compiler reports a
migration error rather than retaining or silently applying alternate interpretations.
Keep the chosen prompt, expression or other ordinary field as the program's meaning.
Resolve uncertainty outside the language before treating a program as final.

Existing normalized-object unknown-key policies remain: stripping schemas discard
extra keys, while strict schemas reject them. Consumers should explicitly remove
legacy annotations from stored definitions. OSL-code diagnostic locations and
ordinary semantic findings are unchanged; the verifier no longer emits reviewer
findings from contested metadata.
