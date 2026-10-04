# Questionnaire provenance removal

Authored QSL describes questionnaire content, logic and declared behavior. It no
longer carries mappings back to an originating questionnaire document.

Remove resource and choice metadata such as:

```hcl
source = { startLine = 1, endLine = 5, excerpt = "Original wording" }
```

The public `DocSpan` type and `DocSpanSchema` are removed. Resource/choice schemas,
generated specification, completion fields and configuration outputs no longer
declare questionnaire `source` metadata. `Dictionary.choices` contains the choice
configuration only. HCL compilation rejects removed resource/choice provenance
with a migration message, including legacy static choice wrappers and native
computed-choice blocks.

Saved normalized objects follow existing unknown-key policies: stripping schemas
drop the removed extra fields, while strict schemas reject them. In particular,
choiceList parsing and its public output validator strip legacy provenance; oneOf
choice records and page declarations reject unknown properties. Migrate persisted
definitions explicitly; do not depend on a uniform unknown-key policy. The
serializer expects schema-validated input and is not a sanitizer for arbitrary
unvalidated legacy objects.

If an import pipeline still needs a mapping to questionnaire pages or excerpts,
keep it in a separate artifact keyed by stable resource identity. It is not a QSL
runtime/configuration field. No replacement mapping service is introduced here.

The following are preserved:

- Internal HCL source text, offsets, line/column ranges and parser source paths.
  These locate errors and power navigation, references and editor diagnostics.
  They are spans in the QSL document only, with no assumed questionnaire or other
  external document origin. Diagnostic `source` strings identify the diagnostic
  producer (for example `questra-hcl`), not an upstream document.
- Asset `source` values that identify real media/data, for example:

  ```hcl
  image "Logo" {
    source = { kind = "url", url = "https://example.com/logo.png" }
  }
  ```

- Data/expression sources, such as `receive.from`, choice source references,
  comprehensions and user-defined object properties named `source`.
- Prompts, choice labels, research ordering, visibility, native page references,
  meaningful response metadata and optional presentation hints.

`contested` reviewer annotations and other possible schema simplifications remain
unchanged pending a separate decision. Native termination migration is deferred.
