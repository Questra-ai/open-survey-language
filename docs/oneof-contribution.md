# A real oneOf contribution example

This uses the registered [one-of.ts](../packages/qsl-core/src/resources/one-of.ts),
not a hypothetical defineResource API. Its normalized input schema composes shared fields and overrides oneOf-specific contracts:

```ts
export const OneOfResourceSchema = z
  .object({
    kind: z.literal("oneOf"),
    name: IdentifierSchema,
    choices: OneOfChoiceSourceSchema,
    ...INPUT_FIELDS,
    ...RESOURCE_TAG_FIELDS,
    prompt: ContentSchema.refine(
      (text) => text.replace(/<[^>]*>/g, "").trim().length > 0,
      "oneOf.prompt must contain nonempty content",
    ),
    input: OneOfInputSchema.optional(),
    validation: z
      .array(
        ConstraintSchema.options.find(
          (option) => option.shape.kind.value === "expression",
        )!,
      )
      .optional(),
    noAnswer: NoAnswerSchema.omit({ optional: true }).strict().optional(),
  })
  .superRefine((resource, ctx) => {
    const spans = [
      [["source"], resource.source],
      ...(resource.choices.kind === "static"
        ? resource.choices.choices.map((c, i) => [
            ["choices", "choices", i, "source"],
            c.source,
          ])
        : []),
    ] as const;
    for (const [path, span] of spans)
      if (
        span &&
        !Array.isArray(span) &&
        "endLine" in span &&
        span.endLine < span.startLine
      )
        ctx.addIssue({
          code: "custom",
          path: path as (string | number)[],
          message: "source.endLine must not precede source.startLine",
        });
  });
```

The `INPUT_FIELDS` mixin supplies prompt, optionality, validation, autoSet and
other common input configuration. `RESOURCE_TAG_FIELDS` supplies common tags and
its boolean visibility expression. Choices can be static, borrowed from a list,
carried forward from selections, or expression-derived. Their nested fields carry
the shared dynamic contracts.

The actual output callback is:

```ts
outputType(resource, member, ctx) {
    const item = choiceSourceType(resource.choices, ctx);
    if (member === "value") return unionType(memberType(item, "value"), "null");
    if (member === "selected")
      return unionType(
        {
          type: "object",
          fields: { value: memberType(item, "value"), label: "string" },
        },
        "null",
      );
    if (member === "otherText" || member === "noAnswer")
      return unionType("string", "null");
    if (member === "entryTrace") return unionType(arrayType("integer"), "null");
  },
```

The resource owns the single-answer projection: generic `memberType` and
`unionType` derive `.value` and a minimal `.selected` answer snapshot. Other text, opt-out and trace outputs remain distinct from configuration. `choiceSourceType` is an optional
survey-layer helper for following the existing ChoiceSource authoring union;
the generic type engine has no choice primitive or resource-kind switch.
`.answered` and `.presented` are boolean capabilities declared by
the resource. The mapper remains resource-owned. The custom verifier retains
choice-domain rules; it does not manually walk prompt, constraints or other common
dynamic fields.

Run [examples/oneof-contract.qsl](../examples/oneof-contract.qsl). It includes:

```hcl
compute "AnswerOptions" {
  type = "array"
  expression = [{ value = true, label = "Yes" }, { value = false, label = "No" }]
}
oneOf "Consent" {
  prompt = "May we continue?"
  choices = { kind = "expression", expression = AnswerOptions.value }
}
compute "ConsentCopy" {
  type = "boolean"
  expression = Consent.value
}
```

The declared output is `boolean | null`; changing ConsentCopy to `type = "number"`
produces a type error at `Consent.value`. The same file's numeric Rating choices
produce `integer | null`, accepted by a numeric compute. `Consent.selected.label`
is string. The dynamic list is evaluated later by the consumer runtime.

There is no new prior-answer-only restriction: global forward references remain
legal. The actual input field is `optional`, not the illustrative `required` flag
from the earlier design sketch. A new resource follows this pattern by declaring
its schemas and output callback, writing its HCL mapper and only its domain rules,
then registering the kind and adding positive/negative examples.

`expressions/value-types.test.ts`, the all-example round-trip suite, the dynamic
mutation tests, and `fixtures/dynamic-golden.json` test this example. Native VS Code
and Monaco consume that same golden; no editor-specific inference is required.
