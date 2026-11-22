import {
  checkboxBoundsSchema,
  checkCheckboxBounds,
} from "./checkbox-bounds.ts";
/**
 * `checkbox` — multi-select input binding. Presents a prompt and lets the
 * respondent pick one or more choices; optional permits zero.
 *
 * Authored as `checkbox "<Name>" { prompt = "...", choices = [ ... ] }`, where
 * `choices` is a literal list of choices and groups or an expression.
 */
import { z } from "zod";
import { IdentifierSchema } from "../shared/identifier.ts";
import { verifyInputResourceCommon } from "../verifier/input-resource.ts";
import { defineResource } from "./definition.ts";
import { checkboxOutputs, CheckboxChoicesSchema } from "./checkbox-answer.ts";
import {
  choiceQuestionFields,
  choiceQuestionToHcl,
  readChoiceQuestion,
} from "./choice-question.ts";

export {
  CheckboxChoiceSchema,
  CheckboxChoicesSchema,
} from "./checkbox-answer.ts";

/** @public */
export const CheckboxResourceSchema = z
  .object({
    kind: z.literal("checkbox"),
    name: IdentifierSchema,
    ...checkboxBoundsSchema.shape,
    ...choiceQuestionFields("checkbox", CheckboxChoicesSchema),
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
  toHcl: choiceQuestionToHcl,
  fromHcl(label, body, ctx) {
    const name = label!;
    return {
      kind: "checkbox",
      name,
      ...(body.min !== undefined ? { min: body.min as number } : {}),
      ...(body.max !== undefined ? { max: body.max as number } : {}),
      ...readChoiceQuestion("checkbox", name, body, ctx, []),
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
