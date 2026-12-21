import { z } from "zod";
import { ELEMENT_FIELDS } from "../shared/element-fields.ts";
import { expressionField } from "../shared/expression.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import { defineResource } from "./definition.ts";
import { responseStatus } from "./research-question.ts";

/** @public */
export const AiFollowUpResourceSchema = z.object({
  kind: z.literal("aiFollowUp"),
  name: IdentifierSchema,
  question: expressionField("string"),
  answer: expressionField("string"),
  objective: expressionField("string").optional(),
  maxTurns: z.number().int().positive().optional(),
  optional: z.boolean().optional(),
  ...ELEMENT_FIELDS,
});

/** @public */
export type AiFollowUpResource = z.infer<typeof AiFollowUpResourceSchema>;

export const aiFollowUpKind = defineResource<AiFollowUpResource>({
  kind: "aiFollowUp",
  schema: AiFollowUpResourceSchema,
  description:
    "Asks open-ended follow-ups tailored to a question and answer. An optional objective guides the exchange. maxTurns defaults to one.",
  authoring: "named",
  members: {
    turns: {
      schema: z.array(
        z
          .object({ question: z.string(), answer: z.string().nullable() })
          .strict(),
      ),
      description:
        "Follow-ups shown in order, each with its wording and reply (null if unanswered). Empty when none were shown.",
      example: "details.turns",
    },
    ...responseStatus("details"),
  },
  fromHcl(label, body, ctx) {
    const optional = ctx.stripInterp(body.optional);
    return {
      kind: "aiFollowUp",
      name: label!,
      question: ctx.requireRuntimeExpression(body.question, "question"),
      answer: ctx.requireRuntimeExpression(body.answer, "answer"),
      ...(body.objective !== undefined
        ? {
            objective: ctx.requireRuntimeExpression(
              body.objective,
              "objective",
            ),
          }
        : {}),
      ...(body.maxTurns !== undefined
        ? { maxTurns: ctx.stripInterp(body.maxTurns) }
        : {}),
      ...(optional !== undefined && optional !== false ? { optional } : {}),
      ...ctx.readElementFields(body),
    } as AiFollowUpResource;
  },
  verify(resource, ctx) {
    ctx.scope.declared.set(resource.name, "aiFollowUp");
  },
});
