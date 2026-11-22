/**
 * `rank` — ranked input binding. Presents a prompt and lets the respondent
 * rank choices, bounded by `min` / `max` ranked choices.
 *
 * Authored as `rank "<Name>" { prompt = "...", choices = [ ... ], min = 1, max = 5 }`,
 * where `choices` is a literal list of choices and groups or an expression.
 */
import { z } from "zod";
import { IdentifierSchema } from "../shared/identifier.ts";
import {
  ChoiceSchema,
  ChoiceValueSchema,
  choiceEntriesSchema,
} from "../shared/choice.ts";
import { arrayType, unionType } from "../expressions/value-types.ts";
import type { OutputContext } from "../expressions/resource-types.ts";
import { verifyInputResourceCommon } from "../verifier/input-resource.ts";
import { defineResource } from "./definition.ts";
import {
  choiceQuestionFields,
  choiceQuestionOutputs,
  choiceQuestionToHcl,
  choiceValueType,
  readChoiceQuestion,
  selectedChoiceType,
  SelectedChoiceSchema,
} from "./choice-question.ts";

/** A ranked choice: `exclusive` and `terminate` do not apply to a ranking. */
export const RankChoiceSchema = ChoiceSchema.omit({
  exclusive: true,
  terminate: true,
}).strict();
export const RankChoicesSchema = choiceEntriesSchema(RankChoiceSchema, "rank");

/** @public */
export const RankResourceSchema = z.object({
  kind: z.literal("rank"),
  name: IdentifierSchema,
  /** Fewest choices to rank. */
  min: z.number().int().min(0).optional(),
  /** Most choices to rank. "Rank your top 3" is `min = 3, max = 3`. */
  max: z.number().int().min(1).optional(),
  ...choiceQuestionFields("rank", RankChoicesSchema),
});

/** @public */
export type RankResource = z.infer<typeof RankResourceSchema>;

const rankOutputs = {
  value: {
    schema: z.array(ChoiceValueSchema).nullable(),
    description: "The ranked values in rank order, or null.",
    example: "order.value[0]",
    type: (resource: RankResource, ctx: OutputContext) =>
      unionType(arrayType(choiceValueType(resource, ctx)), "null"),
  },
  selected: {
    schema: z.array(SelectedChoiceSchema),
    description:
      "The ranked choices as `{ value, label, otherText }` records in rank order; [] when unanswered.",
    example: "order.selected[0].label",
    type: (resource: RankResource, ctx: OutputContext) =>
      arrayType(selectedChoiceType(resource, ctx)),
  },
  ...choiceQuestionOutputs<
    RankResource,
    typeof RankChoicesSchema,
    typeof RankChoiceSchema
  >("order", RankChoicesSchema, RankChoiceSchema),
};

export const rankKind = defineResource<RankResource>({
  kind: "rank",
  schema: RankResourceSchema,
  description:
    "Ranked input. Respondent ranks choices from a literal list or an expression, bounded by min/max.",
  authoring: "named",
  inputBinding: true,
  members: rankOutputs,
  toHcl: choiceQuestionToHcl,
  fromHcl(label, body, ctx) {
    const name = label!;
    const min = ctx.toNumber(body["min"]);
    const max = ctx.toNumber(body["max"]);
    return {
      kind: "rank",
      name,
      ...(min !== undefined ? { min } : {}),
      ...(max !== undefined ? { max } : {}),
      ...readChoiceQuestion("rank", name, body, ctx, [
        "exclusive",
        "terminate",
      ]),
    } as RankResource;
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
        reason: "rank min must not exceed max",
      });
    verifyInputResourceCommon(resource, ctx);
    ctx.visitDataType(
      {
        kind: "rank",
        choices: resource.choices,
        ...(resource.min !== undefined ? { min: resource.min } : {}),
        ...(resource.max !== undefined ? { max: resource.max } : {}),
      },
      ctx.path,
      resource.name,
    );
  },
});
