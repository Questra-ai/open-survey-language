# Attributes that are not part of a definition

An OSL definition describes questionnaire content, logic and declared behavior.
Two kinds of metadata are deliberately outside the language. HCL compilation
rejects both with a diagnostic that says how to fix the definition.

## Questionnaire source mappings (`source`)

A resource or choice does not carry a mapping back to an originating
questionnaire document. This is rejected:

```hcl
source = { startLine = 1, endLine = 5, excerpt = "Original wording" }
```

It is rejected on resources and choices, including static choice wrappers and
computed-choice blocks. Schemas, the generated specification, completion fields
and configuration outputs declare no such `source`; `dictionary.choices`
contains the choice configuration only. If a pipeline needs a mapping to
questionnaire pages or excerpts, keep it in a separate artifact keyed by stable
resource identity.

Normalized objects follow each schema's unknown-key policy: stripping schemas
drop an extra `source` field, strict schemas reject it. For example, choiceList
parsing and its output validator strip it, while oneOf choice records and page
declarations reject unknown properties. The serializer expects schema-validated
input and is not a sanitizer for arbitrary objects.

These uses of `source` are part of the language and are unaffected:

- Asset `source` values that identify real media or data:

  ```hcl
  image "logo" {
    source = { kind = "url", url = "https://example.com/logo.png" }
  }
  ```

- Data and expression sources, such as `receive.from`, choice source references,
  comprehensions and user-defined object properties named `source`.
- HCL source text, offsets, line/column ranges and parser source paths. These
  locate errors and power navigation, references and editor diagnostics. They
  are spans in the OSL document only. A diagnostic's `source` string identifies
  the diagnostic producer (for example `osl-hcl`).

## Reviewer annotations (`contested`)

Alternate wording, interpretation candidates and review reasons are not survey
logic, so a resource-level `contested = { ... }` attribute is rejected. Keep the
chosen prompt, expression or other ordinary field as the definition's meaning,
and resolve uncertainty outside the language. There is no replacement field;
for opaque key-value metadata see [annotations](annotations.md).

The same unknown-key policies apply to normalized objects: stripping schemas
discard the key and strict schemas reject it. The verifier emits no findings
from such metadata.
