# Scalar review and trace retirement

`scalar` is one input resource with text, paragraph, number, integer, boolean and
date discriminators. Text/paragraph and number/integer also support repeat. Review
of a discriminator does not introduce a separate resource kind.

## Implemented: remove legacy scalar entryTrace

Remove authored `entryTrace` from scalar declarations and expressions referencing
`Question.entryTrace`. HCL compilation and output-member verification now reject
these with migration/availability errors. The property is absent from scalar
configuration types, generated schemas and editor attribute completion. Existing
normalized-schema unknown-key policy is preserved: migrate saved IR explicitly
rather than relying on unknown properties being stripped. The verifier also flags
legacy trace properties on directly supplied unnormalized resource objects.

There is no replacement scalar sampling metric or client reporting requirement.
Page telemetry remains the independent server-inferred elapsed-time contract.
Choice-level otherSpecify traces are outside this scalar change and are unchanged.

## Pending: coherent answers and presentation appendages

The scalar answer contract remains under review. The legacy noAnswer object has
code, label and optional; it has no separate companion-input definition. Question
optional and noAnswer.optional are distinct settings. The latter must not be
removed on the assumption that it merely duplicates question requiredness.
Whether it governs the same input or a distinct follow-up input must be made
explicit before defining answer coexistence/shape and the associated validator.
The earlier oneOf/manyOf removal of this flag requires separate review against
that clarified intent; this scalar change does not revise their contracts.

Current input.mask remains structured configuration. Placeholder/hint fields and
where their content belongs are proposals, not implemented fields. Authoritative
validation remains separate from client formatting guidance. No Publish or other
consumer implementation is changed here.
