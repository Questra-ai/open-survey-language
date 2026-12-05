/**
 * A `confirmation` rule: a one-time soft prompt shown when `when` holds on an
 * otherwise valid submission. The first submission matching an unprompted rule
 * stays on the screen and shows `message`; resubmitting proceeds without
 * prompting for that rule again.
 */
import { z } from "zod";
import { ContentSchema } from "./content.ts";
import { expressionField } from "./expression.ts";

/** @public */
export const ConfirmationSchema = z
  .object({
    when: expressionField("boolean"),
    message: ContentSchema.refine(
      (text) => text.trim().length > 0,
      "confirmation.message must contain nonempty content",
    ),
  })
  .strict();

/** @public */
export type Confirmation = z.infer<typeof ConfirmationSchema>;
