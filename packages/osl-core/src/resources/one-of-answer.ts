import { z } from "zod";
import { outputSchema } from "./definition.ts";
import { choiceSourceType } from "../shared/answer-types.ts";
import { memberType, unionType } from "../expressions/value-types.ts";
import type { OneOfResource } from "./one-of.ts";
import type { OutputContext } from "../expressions/resource-types.ts";
import { ChoiceValueSchema } from "../shared/choice.ts";

/** Expression-visible answer snapshot, not an OSP transport or an evaluator.
 * Consumers must resolve labels and validate membership/visibility/predicates first.
 */
export const oneOfOutputs = {
  value: {
    schema: ChoiceValueSchema.nullable(),
    description: "Submitted typed value or null.",
    example: "pick.value",
    type: (resource: OneOfResource, ctx: OutputContext) =>
      unionType(
        memberType(choiceSourceType(resource.choices, ctx), "value"),
        "null",
      ),
  },
  selected: {
    schema: z
      .object({ value: ChoiceValueSchema, label: z.string() })
      .strict()
      .nullable(),
    description:
      "Nullable submitted value/resolved-label snapshot; configuration is separate.",
    example: "pick.selected.label",
    type: (resource: OneOfResource, ctx: OutputContext) =>
      unionType(
        {
          type: "object",
          fields: {
            value: memberType(choiceSourceType(resource.choices, ctx), "value"),
            label: "string",
          },
        },
        "null",
      ),
  },
  answered: {
    schema: z.boolean(),
    description: "A choice or explicit opt-out was submitted.",
    example: "pick.answered",
  },
  presented: {
    schema: z.boolean(),
    description: "Execution presented this resource.",
    example: "pick.presented",
  },
  otherText: {
    schema: z.string().nullable(),
    description: "Submitted other-specify text, or null.",
    example: "pick.otherText",
  },
  noAnswer: {
    schema: z.string().nullable(),
    description: "Submitted opt-out code, or null.",
    example: "pick.noAnswer",
  },
  entryTrace: {
    schema: z.array(z.number().int().nonnegative()).nullable(),
    description:
      "Character-length samples; null when disabled, empty before sampling.",
    example: "pick.entryTrace",
  },
};

/** @public */
export const OneOfAnswerSchema = outputSchema(oneOfOutputs).superRefine(
  (answer, ctx) => {
    const chosen = answer.selected !== null;
    const optedOut = answer.noAnswer !== null;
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
    if (chosen && optedOut)
      ctx.addIssue({
        code: "custom",
        path: ["noAnswer"],
        message: "a selected choice and noAnswer are mutually exclusive",
      });
    if (answer.answered !== (chosen || optedOut))
      ctx.addIssue({
        code: "custom",
        path: ["answered"],
        message: "answered must reflect a selected choice or explicit opt-out",
      });
    if (answer.otherText !== null && !chosen)
      ctx.addIssue({
        code: "custom",
        path: ["otherText"],
        message: "otherText requires a selected choice",
      });
  },
);
/** @public */
export type OneOfAnswer = z.infer<typeof OneOfAnswerSchema>;
