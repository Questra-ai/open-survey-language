/**
 * `radio` — single-select input binding. Presents a prompt and lets the
 * respondent pick exactly one choice.
 *
 * Authored as `radio "<Name>" { prompt = "...", choices = [ ... ] }`, where
 * `choices` is a literal list of choices and groups or an expression.
 */
import { z } from "zod";
import { IdentifierSchema } from "../shared/identifier.ts";
import { verifyInputResourceCommon } from "../verifier/input-resource.ts";
import { defineResource } from "./definition.ts";
import { radioOutputs, RadioChoicesSchema } from "./radio-answer.ts";
import {
  choiceQuestionFields,
  choiceQuestionToHcl,
  readChoiceQuestion,
} from "./choice-question.ts";

export { RadioChoiceSchema, RadioChoicesSchema } from "./radio-answer.ts";

/** @public */
export const RadioResourceSchema = z.object({
  kind: z.literal("radio"),
  name: IdentifierSchema,
  ...choiceQuestionFields("radio", RadioChoicesSchema),
});

/** @public */
export type RadioResource = z.infer<typeof RadioResourceSchema>;

export const radioKind = defineResource<RadioResource>({
  kind: "radio",
  schema: RadioResourceSchema,
  description:
    "Single-select input. Respondent picks one choice from a literal list or an expression.",
  authoring: "named",
  inputBinding: true,
  members: radioOutputs,
  toHcl: choiceQuestionToHcl,
  fromHcl(label, body, ctx) {
    const name = label!;
    return {
      kind: "radio",
      name,
      ...readChoiceQuestion("radio", name, body, ctx, ["exclusive"]),
    } as RadioResource;
  },
  verify(resource, ctx) {
    verifyInputResourceCommon(resource, ctx);
    ctx.visitDataType(
      { kind: "radio", choices: resource.choices },
      ctx.path,
      resource.name,
    );
  },
});
