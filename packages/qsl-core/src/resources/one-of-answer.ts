import { z } from "zod";
import { ChoiceValueSchema } from "../shared/choice.ts";

/** Expression-visible answer snapshot, not an OSP transport or an evaluator.
 * Consumers must resolve labels and validate membership/visibility/predicates first.
 */
export const OneOfAnswerSchema = z
  .object({
    value: ChoiceValueSchema.nullable(),
    selected: z
      .object({ value: ChoiceValueSchema, label: z.string() })
      .strict()
      .nullable(),
    answered: z.boolean(),
    presented: z.boolean(),
    otherText: z.string().nullable(),
    noAnswer: z.string().nullable(),
    entryTrace: z.array(z.number().int().nonnegative()).nullable(),
  })
  .strict()
  .superRefine((answer, ctx) => {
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
  });
export type OneOfAnswer = z.infer<typeof OneOfAnswerSchema>;
