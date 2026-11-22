import { z } from "zod";
import { outputSchema } from "./definition.ts";
import { unionType } from "../expressions/value-types.ts";
import type { RadioResource } from "./radio.ts";
import type { OutputContext } from "../expressions/resource-types.ts";
import {
  ChoiceSchema,
  ChoiceValueSchema,
  choiceEntriesSchema,
} from "../shared/choice.ts";
import {
  choiceQuestionOutputs,
  choiceValueType,
  selectedChoiceType,
  SelectedChoiceSchema,
} from "./choice-question.ts";

/** A radio choice: no `exclusive`, since one pick is already exclusive. */
export const RadioChoiceSchema = ChoiceSchema.omit({
  exclusive: true,
}).strict();
export const RadioChoicesSchema = choiceEntriesSchema(
  RadioChoiceSchema,
  "radio",
);

const answer = {
  value: {
    schema: ChoiceValueSchema.nullable(),
    description: "The picked value, or null.",
    example: "pick.value",
    type: (resource: RadioResource, ctx: OutputContext) =>
      unionType(choiceValueType(resource, ctx), "null"),
  },
  selected: {
    schema: SelectedChoiceSchema.nullable(),
    description:
      "The picked choice as `{ value, label, otherText }`, or null. `otherText` is the write-in of an `otherSpecify` choice, else null.",
    example: "pick.selected.otherText",
    type: (resource: RadioResource, ctx: OutputContext) =>
      unionType(selectedChoiceType(resource, ctx), "null"),
  },
};

/** Expression-visible outputs, not an OSP transport or an evaluator. */
export const radioOutputs = {
  ...answer,
  ...choiceQuestionOutputs<
    RadioResource,
    typeof RadioChoicesSchema,
    typeof RadioChoiceSchema
  >("pick", RadioChoicesSchema, RadioChoiceSchema),
};

/** The answer part of the outputs: `value`, `selected`, `answered`, `presented`.
 * Consumers resolve labels and validate membership and visibility first.
 * @public */
export const RadioAnswerSchema = outputSchema({
  ...answer,
  answered: radioOutputs.answered,
  presented: radioOutputs.presented,
}).superRefine((answer, ctx) => {
  const chosen = answer.selected !== null;
  if (
    chosen !== (answer.value !== null) ||
    (chosen && answer.selected!.value !== answer.value)
  )
    ctx.addIssue({
      code: "custom",
      path: ["selected"],
      message:
        "selected and value must be absent together or contain the same typed value",
    });
  if (answer.answered !== chosen)
    ctx.addIssue({
      code: "custom",
      path: ["answered"],
      message: "answered must reflect a selected choice",
    });
});
/** @public */
export type RadioAnswer = z.infer<typeof RadioAnswerSchema>;
