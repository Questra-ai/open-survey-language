import { z } from "zod";
import { InputSpecSchema } from "./input-spec.ts";
import { ChoiceValueSchema } from "./choice.ts";
import { expressionField } from "./expression.ts";
export function selectionInputSchema(kind: string) {
  return InputSpecSchema.pick({
    randomize: true,
    alphabetize: true,
    orderFrom: true,
  })
    .extend({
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
          message: `${kind} ordering must choose only one of randomize, alphabetize or orderFrom`,
        });
    });
}
