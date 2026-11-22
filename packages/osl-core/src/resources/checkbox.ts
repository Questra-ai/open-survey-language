import {
  checkboxBoundsSchema,
  checkCheckboxBounds,
} from "./checkbox-bounds.ts";
/**
 * `checkbox` — multi-select input binding. Presents a prompt and lets the
 * respondent pick one or more choices from a `ChoiceSource`; optional permits zero.
 *
 * Authored as `checkbox "<Name>" { prompt = "...", choices = { ... } }`.
 */
import { z } from "zod";
import { ChoiceSourceSchema } from "../shared/choice-source.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import { INPUT_FIELDS, readInputFields } from "../shared/input-fields.ts";
import { RESOURCE_TAG_FIELDS } from "../shared/resource-tags.ts";
import { verifyInputResourceCommon } from "../verifier/input-resource.ts";
import { defineResource } from "./definition.ts";
import { checkboxOutputs } from "./checkbox-answer.ts";

import { ContentSchema } from "../shared/content.ts";
import { ChoiceSchema } from "../shared/choice.ts";
import { selectionInputSchema } from "../shared/selection-input.ts";
import { NoAnswerSchema } from "../shared/no-answer.ts";
import { expressionField } from "../shared/expression.ts";

export const CheckboxInputSchema = selectionInputSchema("checkbox");
export const CheckboxChoiceSchema = ChoiceSchema.omit({
  when: true,
}).strict();
export const CheckboxChoicesSchema = z
  .array(CheckboxChoiceSchema)
  .superRefine((choices, ctx) => {
    const seen = new Set<string>();
    choices.forEach((choice, i) => {
      const key = `${typeof choice.value}:${JSON.stringify(choice.value)}`;
      if (seen.has(key))
        ctx.addIssue({
          code: "custom",
          path: [i, "value"],
          message: "checkbox choice values must be unique by type and value",
        });
      seen.add(key);
    });
  });
const CheckboxChoiceSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("static"), choices: CheckboxChoicesSchema }),
  ...ChoiceSourceSchema.options.slice(1, 3),
  z.object({
    kind: z.literal("expression"),
    expression: expressionField(CheckboxChoicesSchema),
  }),
]);

/** @public */
export const CheckboxResourceSchema = z
  .object({
    kind: z.literal("checkbox"),
    name: IdentifierSchema,
    ...checkboxBoundsSchema.shape,
    choices: CheckboxChoiceSourceSchema,
    ...INPUT_FIELDS,
    ...RESOURCE_TAG_FIELDS,
    prompt: ContentSchema.refine(
      (text) => text.replace(/<[^>]*>/g, "").trim().length > 0,
      "checkbox.prompt must contain nonempty content",
    ),
    input: CheckboxInputSchema.optional(),
    noAnswer: NoAnswerSchema.omit({ optional: true }).strict().optional(),
  })
  .superRefine(checkCheckboxBounds);

/** @public */
export type CheckboxResource = z.infer<typeof CheckboxResourceSchema>;

export const checkboxKind = defineResource<CheckboxResource>({
  kind: "checkbox",
  schema: CheckboxResourceSchema,
  description:
    "Multi-select input. Requires at least one selection by default; optional permits empty selections. Nonempty answers obey min/max.",
  authoring: "named",
  inputBinding: true,
  members: checkboxOutputs,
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
          return ctx.attribute(key, value);
        }),
    );
  },
  fromHcl(label, body, ctx) {
    const name = label!;
    if (body["choices"] === undefined) {
      throw new Error(
        `checkbox "${name}" must declare \`choices\` (e.g. \`choices = [ ... ]\` or \`choices = { kind = "fromSelections", ... }\`)`,
      );
    }
    if (body.prompt === undefined)
      throw new Error(`checkbox "${name}" requires prompt`);
    const mappedChoices =
      typeof body.choices === "string"
        ? {
            kind: "expression" as const,
            expression: ctx.requireRuntimeExpression(body.choices, "choices"),
          }
        : ctx.mapChoiceSource(body.choices);
    return {
      kind: "checkbox",
      name,
      ...(body.min !== undefined ? { min: body.min as number } : {}),
      ...(body.max !== undefined ? { max: body.max as number } : {}),
      ...readInputFields("checkbox", name, body, ctx),
      choices: mappedChoices,
      ...ctx.readResourceTags(body),
    } as CheckboxResource;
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
        reason: "checkbox min must not exceed max",
      });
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
            "checkbox fromSelections requires a selection-producing radio, checkbox or rank resource",
        });
    }
    ctx.visitDataType(
      {
        kind: "checkbox",
        choices: resource.choices,
        ...(resource.min !== undefined ? { min: resource.min } : {}),
        ...(resource.max !== undefined ? { max: resource.max } : {}),
      },
      ctx.path,
      resource.name,
    );
  },
});
