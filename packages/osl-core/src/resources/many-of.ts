import { manyOfBoundsSchema, checkManyOfBounds } from "./many-of-bounds.ts";
/**
 * `manyOf` — multi-select input binding. Presents a prompt and lets the
 * respondent pick one or more choices from a `ChoiceSource`; optional permits zero.
 *
 * Authored as `manyOf "<Name>" { prompt = "...", choices = { ... } }`.
 */
import { z } from "zod";
import { ChoiceSourceSchema } from "../shared/choice-source.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import { INPUT_FIELDS, readInputFields } from "../shared/input-fields.ts";
import { RESOURCE_TAG_FIELDS } from "../shared/resource-tags.ts";
import { verifyInputResourceCommon } from "../verifier/input-resource.ts";
import { defineResource } from "./definition.ts";
import { manyOfOutputs } from "./many-of-answer.ts";

import { ContentSchema } from "../shared/content.ts";
import { ChoiceSchema } from "../shared/choice.ts";
import { ConstraintSchema } from "../shared/constraint.ts";
import { selectionInputSchema } from "../shared/selection-input.ts";
import { NoAnswerSchema } from "../shared/no-answer.ts";
import { expressionField } from "../shared/expression.ts";

export const ManyOfInputSchema = selectionInputSchema("manyOf");
export const ManyOfChoiceSchema = ChoiceSchema.omit({
  when: true,
}).strict();
export const ManyOfChoicesSchema = z
  .array(ManyOfChoiceSchema)
  .superRefine((choices, ctx) => {
    const seen = new Set<string>();
    choices.forEach((choice, i) => {
      const key = `${typeof choice.value}:${JSON.stringify(choice.value)}`;
      if (seen.has(key))
        ctx.addIssue({
          code: "custom",
          path: [i, "value"],
          message: "manyOf choice values must be unique by type and value",
        });
      seen.add(key);
    });
  });
const ManyOfChoiceSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("static"), choices: ManyOfChoicesSchema }),
  ...ChoiceSourceSchema.options.slice(1, 3),
  z.object({
    kind: z.literal("expression"),
    expression: expressionField(ManyOfChoicesSchema),
  }),
]);

/** @public */
export const ManyOfResourceSchema = z
  .object({
    kind: z.literal("manyOf"),
    name: IdentifierSchema,
    ...manyOfBoundsSchema.shape,
    choices: ManyOfChoiceSourceSchema,
    ...INPUT_FIELDS,
    ...RESOURCE_TAG_FIELDS,
    prompt: ContentSchema.refine(
      (text) => text.replace(/<[^>]*>/g, "").trim().length > 0,
      "manyOf.prompt must contain nonempty content",
    ),
    input: ManyOfInputSchema.optional(),
    validation: z
      .array(
        ConstraintSchema.options.find(
          (option) => option.shape.kind.value === "expression",
        )!,
      )
      .optional(),
    noAnswer: NoAnswerSchema.omit({ optional: true }).strict().optional(),
  })
  .superRefine(checkManyOfBounds);

/** @public */
export type ManyOfResource = z.infer<typeof ManyOfResourceSchema>;

export const manyOfKind = defineResource<ManyOfResource>({
  kind: "manyOf",
  schema: ManyOfResourceSchema,
  description:
    "Multi-select input. Requires at least one selection by default; optional permits empty selections. Nonempty answers obey min/max.",
  authoring: "named",
  inputBinding: true,
  members: manyOfOutputs,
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
        `manyOf "${name}" must declare \`choices\` (e.g. \`choices = [ ... ]\` or \`choices = { kind = "fromSelections", ... }\`)`,
      );
    }
    if (body.prompt === undefined)
      throw new Error(`manyOf "${name}" requires prompt`);
    if (ctx.isObject(body.noAnswer) && body.noAnswer.optional !== undefined)
      throw new Error(
        "manyOf.noAnswer.optional is not supported; an explicit opt-out satisfies requiredness and bypasses value predicates",
      );
    if (body.validation !== undefined && !Array.isArray(body.validation))
      throw new Error(
        "manyOf.validation must be an array of boolean predicates",
      );
    if (Array.isArray(body.validation))
      for (const v of body.validation) {
        if (
          !ctx.isObject(v) ||
          (v.kind !== undefined && v.kind !== "expression") ||
          v.expression === undefined
        )
          throw new Error(
            "manyOf.validation accepts only { expression, message? } predicates",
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
    return {
      kind: "manyOf",
      name,
      ...(body.min !== undefined ? { min: body.min as number } : {}),
      ...(body.max !== undefined ? { max: body.max as number } : {}),
      ...readInputFields("manyOf", name, normalizedBody, ctx),
      choices: mappedChoices,
      ...ctx.readResourceTags(body),
    } as ManyOfResource;
  },
  verify(resource, ctx) {
    if (
      resource.min !== undefined &&
      resource.max !== undefined &&
      resource.min > resource.max
    )
      ctx.emit({
        path: `${ctx.path}.min`,
        level: "low",
        reason: "manyOf min must not exceed max",
      });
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
            "manyOf fromSelections requires a selection-producing oneOf, manyOf or orderOf resource",
        });
    }
    ctx.visitDataType(
      {
        kind: "manyOf",
        choices: resource.choices,
        ...(resource.min !== undefined ? { min: resource.min } : {}),
        ...(resource.max !== undefined ? { max: resource.max } : {}),
      },
      ctx.path,
      resource.name,
    );
  },
});
