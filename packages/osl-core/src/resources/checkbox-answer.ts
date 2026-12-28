import {
  checkboxBoundsSchema,
  checkboxMinimumSatisfied,
} from "./checkbox-bounds.ts";
import { z } from "zod";
import { outputSchema } from "./definition.ts";
import {
  ChoiceSchema,
  ChoiceValueSchema,
  choiceEntriesSchema,
  flattenChoices,
  type ChoiceEntry,
} from "../shared/choice.ts";
import { arrayType, unionType } from "../expressions/value-types.ts";
import type { CheckboxResource } from "./checkbox.ts";
import type { OutputContext } from "../expressions/resource-types.ts";
import {
  choiceQuestionOutputs,
  choiceValueType,
  otherSpecifyRequired,
  selectedChoiceType,
  SelectedChoiceSchema,
} from "./choice-question.ts";

export const CheckboxChoiceSchema = ChoiceSchema.strict();
export const CheckboxChoicesSchema = choiceEntriesSchema(
  CheckboxChoiceSchema,
  "checkbox",
);

const answer = {
  value: {
    schema: z.array(ChoiceValueSchema).nullable(),
    description:
      "The picked values in the order picked; null when nothing is picked, including an optional question submitted empty.",
    example: "pick.value",
    type: (resource: CheckboxResource, ctx: OutputContext) =>
      unionType(arrayType(choiceValueType(resource, ctx)), "null"),
  },
  selected: {
    schema: z.array(SelectedChoiceSchema),
    description:
      "The picked choices as `{ value, label, otherText }` records in the order picked; [] when unanswered. Each remaining pick is ordered by when it was last made.",
    example: "pick.selected[0].otherText",
    type: (resource: CheckboxResource, ctx: OutputContext) =>
      arrayType(selectedChoiceType(resource, ctx)),
  },
};

export const checkboxOutputs = {
  ...answer,
  ...choiceQuestionOutputs<
    CheckboxResource,
    typeof CheckboxChoicesSchema,
    typeof CheckboxChoiceSchema
  >("pick", CheckboxChoicesSchema, CheckboxChoiceSchema),
};

/** The answer part of the outputs: `value`, `selected`, `answered`, `presented`.
 * Structural, not a transport or respondent server. Hosts validate resolved
 * membership, visibility, bounds, exclusivity and required other text before
 * publishing a snapshot.
 * An optional question submitted with nothing picked is unanswered: its value is
 * null, never an empty array. Use checkboxAnswerSchemaFor to enforce bounds for a
 * declaration.
 * @public */
export const CheckboxAnswerSchema = outputSchema({
  ...answer,
  answered: checkboxOutputs.answered,
  presented: checkboxOutputs.presented,
}).superRefine((answer, ctx) => {
  const submitted = answer.value !== null;
  const issue = (path: string, message: string) =>
    ctx.addIssue({ code: "custom", path: [path], message });
  if (answer.answered !== submitted)
    issue("answered", "answered must be true exactly when something is picked");
  if (answer.value?.length === 0)
    issue("value", "nothing picked is null, not an empty list");
  if (!submitted && answer.selected.length)
    issue("selected", "unanswered snapshots must have empty selected");
  if (submitted) {
    if (
      answer.value!.length !== answer.selected.length ||
      answer.value!.some((value, i) => value !== answer.selected[i]?.value)
    )
      issue("selected", "selected must match value by type, value and order");
    const keys = answer.value!.map(
      (value) => `${typeof value}:${JSON.stringify(value)}`,
    );
    if (new Set(keys).size !== keys.length)
      issue("value", "submitted selections must be unique by type and value");
  }
});
/** @public */
export type CheckboxAnswer = z.infer<typeof CheckboxAnswerSchema>;

/** Validate a worked/submitted snapshot against already resolved visible choices
 * (groups are opened).
 * Does not evaluate expressions, render, collect traces or resolve labels. Pending
 * snapshots remain legal; hosts decide when a response is required and evaluate
 * custom predicates on submitted values.
 * @public */
export function checkboxAnswerSchemaFor(
  resource: Pick<CheckboxResource, "min" | "max" | "optional">,
  visibleChoices: ReadonlyArray<ChoiceEntry>,
) {
  const resolvedChoices = z
    .array(ChoiceSchema)
    .parse(flattenChoices(visibleChoices));
  const keys = resolvedChoices.map(
    (choice) => `${typeof choice.value}:${JSON.stringify(choice.value)}`,
  );
  if (new Set(keys).size !== keys.length)
    throw new Error("resolved choice values must be unique by type and value");
  const count = checkboxBoundsSchema.parse(resource);
  return CheckboxAnswerSchema.superRefine((answer, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });
    if (answer.value === null) return;
    if (!checkboxMinimumSatisfied(answer.value.length, resource))
      issue(["value"], "fewer selections than min");
    if (count.max !== undefined && answer.value.length > count.max)
      issue(["value"], "more selections than max");
    for (const [i, selected] of answer.selected.entries()) {
      const choice = resolvedChoices.find(
        (choice) => choice.value === selected.value,
      );
      if (!choice) {
        issue(
          ["selected", i, "value"],
          "selection must belong to the resolved visible choices",
        );
        continue;
      }
      if (choice.exclusive && answer.value.length > 1)
        issue(
          ["value"],
          "exclusive choice cannot be combined with other selections",
        );
      if (!choice.otherSpecify && selected.otherText !== null)
        issue(
          ["selected", i, "otherText"],
          "text requires otherSpecify on the selected choice",
        );
      if (otherSpecifyRequired(choice) && !selected.otherText?.trim())
        issue(
          ["selected", i, "otherText"],
          "selected choice requires nonempty other text",
        );
    }
  });
}
