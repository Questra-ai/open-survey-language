/**
 * `radio` — single-select input binding. Presents a prompt and lets the
 * respondent pick exactly one choice from a `ChoiceSource`.
 *
 * Authored as `radio "<Name>" { prompt = "...", choices = { ... } }`.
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
import { radioOutputs } from "./radio-answer.ts";

import { ContentSchema } from "../shared/content.ts";
import { ChoiceSchema } from "../shared/choice.ts";
import { ConstraintSchema } from "../shared/constraint.ts";
import { selectionInputSchema } from "../shared/selection-input.ts";
import { NoAnswerSchema } from "../shared/no-answer.ts";
import { expressionField } from "../shared/expression.ts";

export const RadioInputSchema = selectionInputSchema("radio");
export const RadioChoiceSchema = ChoiceSchema.omit({
  exclusive: true,
  when: true,
}).strict();
export const RadioChoicesSchema = z
  .array(RadioChoiceSchema)
  .superRefine((choices, ctx) => {
    const seen = new Set<string>();
    choices.forEach((choice, i) => {
      const key = `${typeof choice.value}:${JSON.stringify(choice.value)}`;
      if (seen.has(key))
        ctx.addIssue({
          code: "custom",
          path: [i, "value"],
          message: "radio choice values must be unique by type and value",
        });
      seen.add(key);
    });
  });
const RadioChoiceSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("static"), choices: RadioChoicesSchema }),
  ...ChoiceSourceSchema.options.slice(1, 3),
  z.object({
    kind: z.literal("expression"),
    expression: expressionField(RadioChoicesSchema),
  }),
]);

/** @public */
export const RadioResourceSchema = z.object({
  kind: z.literal("radio"),
  name: IdentifierSchema,
  choices: RadioChoiceSourceSchema,
  ...INPUT_FIELDS,
  ...RESOURCE_TAG_FIELDS,
  prompt: ContentSchema.refine(
    (text) => text.replace(/<[^>]*>/g, "").trim().length > 0,
    "radio.prompt must contain nonempty content",
  ),
  input: RadioInputSchema.optional(),
  validation: z
    .array(
      ConstraintSchema.options.find(
        (option) => option.shape.kind.value === "expression",
      )!,
    )
    .optional(),
  noAnswer: NoAnswerSchema.omit({ optional: true }).strict().optional(),
});

/** @public */
export type RadioResource = z.infer<typeof RadioResourceSchema>;

export const radioKind = defineResource<RadioResource>({
  kind: "radio",
  schema: RadioResourceSchema,
  description:
    "Single-select input. Respondent picks one choice from a ChoiceSource.",
  authoring: "named",
  inputBinding: true,
  members: radioOutputs,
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
        `radio "${name}" must declare \`choices\` (e.g. \`choices = [ ... ]\` or \`choices = { kind = "fromSelections", ... }\`)`,
      );
    }
    if (body.prompt === undefined)
      throw new Error(`radio "${name}" requires prompt`);
    if (body.validation !== undefined && !Array.isArray(body.validation))
      throw new Error(
        "radio.validation must be an array of boolean predicates",
      );
    if (Array.isArray(body.validation))
      for (const v of body.validation) {
        if (
          !ctx.isObject(v) ||
          (v.kind !== undefined && v.kind !== "expression") ||
          v.expression === undefined
        )
          throw new Error(
            "radio.validation accepts only { expression, message? } predicates",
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
            "radio choices cannot use exclusive; single selection is already exclusive",
          );
        return c;
      });
    }
    return {
      kind: "radio",
      name,
      ...readInputFields("radio", name, normalizedBody, ctx),
      choices: mappedChoices,
      ...ctx.readResourceTags(body),
    } as RadioResource;
  },
  verify(resource, ctx) {
    verifyInputResourceCommon(resource, ctx);
    if (resource.choices.kind === "fromSelections") {
      const source = ctx.scope.resourceScopes?.resources.get(
        resource.choices.sourceName,
      );
      if (source && !["radio", "checkbox", "rank"].includes(source.kind))
        ctx.emit({
          path: `${ctx.path}.choices`,
          level: "low",
          reason:
            "radio fromSelections requires a selection-producing radio, checkbox or rank resource",
        });
    }
    ctx.visitDataType(
      { kind: "radio", choices: resource.choices },
      ctx.path,
      resource.name,
    );
  },
});
