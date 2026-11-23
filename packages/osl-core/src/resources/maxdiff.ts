/**
 * `maxdiff` — one screen of a MaxDiff: the respondent sees a set of items and
 * picks the one that matters most and the one that matters least.
 *
 *   pick "claimSet" { from = claimDesign.versions }
 *
 *   forEach "claimTask" {
 *     over = claimSet.value[0].tasks
 *
 *     maxdiff "priorities" {
 *       prompt     = "Which of these matters most to you, and which matters least?"
 *       set        = claimTask.item
 *       items      = claims.choices
 *       mostLabel  = "Most important"
 *       leastLabel = "Least important"
 *     }
 *   }
 *
 * `set` holds the rows of the current task; `items` is the list the design's
 * numbers refer to, written out or produced by an expression. The order on
 * the screen comes from the design, so there is nothing to order. A
 * best-worst screen is always answered: it takes no `optional`, `default`,
 * `disabled` or `autoSet`.
 */
import { z } from "zod";
import { ContentSchema } from "../shared/content.ts";
import { expressionField } from "../shared/expression.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import type { OutputContext } from "../expressions/resource-types.ts";
import { unanswered } from "../expressions/value-types.ts";
import { defineResource } from "./definition.ts";
import {
  labelledListSchema,
  labelledListToHcl,
  labelledValueType,
  NullableLabelledValueSchema,
  readLabelledList,
  readResearchQuestionFields,
  researchQuestionFields,
  researchQuestionStatus,
  verifyResearchQuestion,
} from "./research-question.ts";

/** @public */
export const MaxdiffResourceSchema = z.object({
  kind: z.literal("maxdiff"),
  name: IdentifierSchema,
  ...researchQuestionFields("maxdiff", ["required"]),
  /** The rows of the current task, usually the iterator of a loop over the tasks of a version a `pick` gave. */
  set: expressionField({
    type: "array",
    items: { type: "object", fields: {}, open: true },
  }),
  /** The items the design's numbers refer to: `{ value, label }` entries. */
  items: labelledListSchema("maxdiff items"),
  /** Names the "most" judgment. */
  mostLabel: ContentSchema,
  /** Names the "least" judgment. */
  leastLabel: ContentSchema,
});

/** @public */
export type MaxdiffResource = z.infer<typeof MaxdiffResourceSchema>;

const pick = (judgment: "most" | "least") => ({
  schema: NullableLabelledValueSchema,
  description: `The item picked as ${judgment} on this screen, as \`{ value, label }\` from \`items\`; null when the screen was not answered.`,
  example: `priorities.${judgment}.label`,
  type: (resource: MaxdiffResource, ctx: OutputContext) =>
    unanswered(labelledValueType(resource.items, ctx)),
});

export const maxdiffKind = defineResource<MaxdiffResource>({
  kind: "maxdiff",
  schema: MaxdiffResourceSchema,
  description:
    "One MaxDiff screen. The respondent picks the most and the least of a set of items: `set` holds the current task's rows, `items` the list the design's numbers refer to. Always answered.",
  authoring: "named",
  inputBinding: true,
  members: {
    most: pick("most"),
    least: pick("least"),
    ...researchQuestionStatus("priorities"),
  },
  toHcl: labelledListToHcl("items"),
  fromHcl(label, body, ctx) {
    const name = label!;
    const owner = `maxdiff "${name}"`;
    for (const field of ["set", "items", "mostLabel", "leastLabel"])
      if (body[field] === undefined)
        throw new Error(`${owner} must declare \`${field}\``);
    return {
      kind: "maxdiff",
      name,
      ...readResearchQuestionFields("maxdiff", name, body, ctx),
      set: ctx.requireRuntimeExpression(body.set, "set"),
      items: readLabelledList(body.items, owner, "items", ctx),
      mostLabel: ctx.readContent(body.mostLabel),
      leastLabel: ctx.readContent(body.leastLabel),
    } as MaxdiffResource;
  },
  verify(resource, ctx) {
    verifyResearchQuestion(resource, ctx);
  },
});
