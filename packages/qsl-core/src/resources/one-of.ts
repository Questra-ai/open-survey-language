/**
 * `oneOf` — single-select input binding. Presents a prompt and lets the
 * respondent pick exactly one choice from a `ChoiceSource`.
 *
 * Authored as `oneOf "<Name>" { prompt = "...", choices = { ... } }`.
 */
import { z } from "zod";
import {
  ChoiceSourceSchema,
  type ChoiceSource,
} from "../shared/choice-source.ts";
import { IdentifierSchema, type Identifier } from "../shared/identifier.ts";
import {
  INPUT_FIELDS,
  readInputFields,
  type InputFields,
} from "../shared/input-fields.ts";
import {
  RESOURCE_TAG_FIELDS,
  type ResourceTags,
} from "../shared/resource-tags.ts";
import { verifyInputResourceCommon } from "../verifier/input-resource.ts";
import { defineResource } from "./definition.ts";
import { oneOfOutputs } from "./one-of-answer.ts";

import { ContentSchema } from "../shared/content.ts";
import { ChoiceSchema, ChoiceValueSchema } from "../shared/choice.ts";
import { ConstraintSchema } from "../shared/constraint.ts";
import { InputSpecSchema } from "../shared/input-spec.ts";
import { NoAnswerSchema } from "../shared/no-answer.ts";
import { DocSpanSchema } from "../shared/doc-span.ts";
import { expressionField } from "../shared/expression.ts";

export const OneOfInputSchema = InputSpecSchema.pick({
  widget: true,
  randomize: true,
  alphabetize: true,
  orderFrom: true,
})
  .extend({
    widget: z.enum(["radio", "dropdown"]).optional(),
    orderFrom: expressionField(z.array(ChoiceValueSchema)).optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (
      [
        !!input.randomize,
        !!input.alphabetize,
        input.orderFrom !== undefined,
      ].filter(Boolean).length > 1
    )
      ctx.addIssue({
        code: "custom",
        message:
          "oneOf ordering must choose only one of randomize, alphabetize or orderFrom",
      });
  });
export const OneOfChoiceSchema = ChoiceSchema.omit({
  exclusive: true,
  when: true,
}).strict();
export const OneOfChoicesSchema = z
  .array(OneOfChoiceSchema)
  .superRefine((choices, ctx) => {
    const seen = new Set<string>();
    choices.forEach((choice, i) => {
      const key = `${typeof choice.value}:${JSON.stringify(choice.value)}`;
      if (seen.has(key))
        ctx.addIssue({
          code: "custom",
          path: [i, "value"],
          message: "oneOf choice values must be unique by type and value",
        });
      seen.add(key);
    });
  });
const OneOfChoiceSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("static"), choices: OneOfChoicesSchema }),
  ...ChoiceSourceSchema.options.slice(1, 3),
  z.object({
    kind: z.literal("expression"),
    expression: expressionField(OneOfChoicesSchema),
  }),
]);

/** @public */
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

/** @public */
export type OneOfResource = z.infer<typeof OneOfResourceSchema>;

export const oneOfKind = defineResource<OneOfResource>({
  kind: "oneOf",
  schema: OneOfResourceSchema,
  description:
    "Single-select input. Respondent picks one choice from a ChoiceSource.",
  authoring: "named",
  inputBinding: true,
  members: oneOfOutputs,
  outputPolicy: "closed",
  toHcl(resource, ctx) {
    return ctx.block(
      Object.entries(resource)
        .filter(
          ([key, value]) =>
            key !== "kind" && key !== "name" && value !== undefined,
        )
        .map(([key, value]) => {
          if (key === "choices" && resource.choices.kind === "expression")
            return ctx.expression("choices", resource.choices.expression);
          if (key === "choices" && resource.choices.kind === "static")
            return ctx.attribute(key, resource.choices.choices);
          if (key === "validation")
            return ctx.attribute(
              key,
              resource.validation?.map(({ kind, ...predicate }) => predicate),
            );
          return ctx.attribute(key, value);
        }),
    );
  },
  fromHcl(label, body, ctx) {
    const name = label!;
    if (body["choices"] === undefined) {
      throw new Error(
        `oneOf "${name}" must declare \`choices\` (e.g. \`choices = [ ... ]\` or \`choices = { kind = "fromSelections", ... }\`)`,
      );
    }
    if (body.prompt === undefined)
      throw new Error(`oneOf "${name}" requires prompt`);
    if (ctx.isObject(body.noAnswer) && body.noAnswer.optional !== undefined)
      throw new Error(
        "oneOf.noAnswer.optional is not supported; an explicit opt-out satisfies requiredness and bypasses value predicates",
      );
    if (body.validation !== undefined && !Array.isArray(body.validation))
      throw new Error(
        "oneOf.validation must be an array of boolean predicates",
      );
    if (Array.isArray(body.validation))
      for (const v of body.validation) {
        if (
          !ctx.isObject(v) ||
          (v.kind !== undefined && v.kind !== "expression") ||
          v.expression === undefined
        )
          throw new Error(
            "oneOf.validation accepts only { expression, message? } predicates",
          );
      }
    const normalizedBody = { ...body };
    if (Array.isArray(body.validation))
      normalizedBody.validation = body.validation.map((v) =>
        ctx.isObject(v) && v.kind === undefined
          ? { ...v, kind: "expression" }
          : v,
      );
    const mappedChoices =
      typeof body.choices === "string"
        ? {
            kind: "expression" as const,
            expression: ctx.requireRuntimeExpression(body.choices, "choices"),
          }
        : ctx.mapChoiceSource(body.choices);
    if (mappedChoices.kind === "static") {
      const raw = Array.isArray(body.choices)
        ? body.choices
        : ctx.isObject(body.choices)
          ? body.choices.choices
          : undefined;
      mappedChoices.choices = mappedChoices.choices.map((c, i) => {
        const input = Array.isArray(raw) ? raw[i] : undefined;
        if (ctx.isObject(input) && input.exclusive !== undefined)
          throw new Error(
            "oneOf choices cannot use exclusive; single selection is already exclusive",
          );
        return {
          ...c,
          ...(ctx.isObject(input) && input.source !== undefined
            ? { source: DocSpanSchema.parse(ctx.mapValue(input.source)) }
            : {}),
        };
      });
    }
    return {
      kind: "oneOf",
      name,
      ...readInputFields("oneOf", name, normalizedBody, ctx),
      choices: mappedChoices,
      ...(body.source !== undefined
        ? { source: DocSpanSchema.parse(ctx.mapValue(body.source)) }
        : {}),
      ...ctx.readResourceTags(body),
      ...ctx.readContested(body),
    } as OneOfResource;
  },
  verify(resource, ctx) {
    verifyInputResourceCommon(resource, ctx);
    if (resource.choices.kind === "fromSelections") {
      const source = ctx.scope.resourceScopes?.resources.get(
        resource.choices.sourceName,
      );
      if (source && !["oneOf", "manyOf", "orderOf"].includes(source.kind))
        ctx.emit({
          path: `${ctx.path}.choices`,
          level: "low",
          reason:
            "oneOf fromSelections requires a selection-producing oneOf, manyOf or orderOf resource",
        });
    }
    if (resource.contested)
      for (const [field, annotation] of Object.entries(resource.contested))
        ctx.emit({
          path: `${ctx.path}.${field}`,
          level: "medium",
          reason: `contested: ${annotation.reason}`,
        });
    ctx.visitDataType(
      { kind: "oneOf", choices: resource.choices },
      ctx.path,
      resource.name,
    );
  },
});
