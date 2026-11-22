import {
  checkboxBoundsSchema,
  checkboxMinimumSatisfied,
} from "./checkbox-bounds.ts";
import { z } from "zod";
import { outputSchema } from "./definition.ts";
import { ChoiceSchema, ChoiceValueSchema } from "../shared/choice.ts";
import { choiceSourceType } from "../shared/answer-types.ts";
import {
  arrayType,
  memberType,
  unionType,
} from "../expressions/value-types.ts";
import { schemaValueType } from "../shared/schema-value-type.ts";
import type { CheckboxResource } from "./checkbox.ts";
import type { OutputContext } from "../expressions/resource-types.ts";

const selectedChoice = z
  .object({
    value: ChoiceValueSchema,
    label: z.string(),
    otherText: z.string().nullable(),
    entryTrace: z.array(z.number().int().nonnegative()).nullable(),
  })
  .strict();
const valueType = (resource: CheckboxResource, ctx: OutputContext) =>
  memberType(choiceSourceType(resource.choices, ctx), "value");

export const checkboxOutputs = {
  value: {
    schema: z.array(ChoiceValueSchema).nullable(),
    description:
      "Submitted typed choice values in selection order; null before submission or on opt-out, [] for a submitted empty selection on an optional question.",
    example: "pick.value",
    type: (resource: CheckboxResource, ctx: OutputContext) =>
      unionType(arrayType(valueType(resource, ctx)), "null"),
  },
  selected: {
    schema: z.array(selectedChoice),
    description:
      "Clean submitted value/resolved-label records in value order, with per-choice nullable otherText and entryTrace; [] when unanswered or opted out. No choice configuration.",
    example: "pick.selected[0].otherText",
    type: (resource: CheckboxResource, ctx: OutputContext) =>
      arrayType({
        type: "object" as const,
        fields: {
          value: valueType(resource, ctx),
          label: "string",
          otherText: unionType("string", "null"),
          entryTrace: schemaValueType(selectedChoice.shape.entryTrace),
        },
      }),
  },
  answered: {
    schema: z.boolean(),
    description:
      "An array (including empty) or explicit opt-out was submitted.",
    example: "pick.answered",
  },
  presented: {
    schema: z.boolean(),
    description:
      "Execution presented this resource; false also permits an auto-set answer.",
    example: "pick.presented",
  },
  noAnswer: {
    schema: z.string().nullable(),
    description:
      "Submitted opt-out code, or null. An explicit opt-out satisfies requiredness and bypasses value predicates and count bounds.",
    example: "pick.noAnswer",
  },
};

/** Structural expression-visible snapshot, not a transport or respondent server.
 * Hosts validate resolved membership, visibility, bounds, exclusivity, required
 * other text and configured opt-out codes before publishing a snapshot.
 * Empty arrays are structurally representable for optional questions; use
 * checkboxAnswerSchemaFor to enforce requiredness and bounds for a declaration.
 * @public */
export const CheckboxAnswerSchema = outputSchema(checkboxOutputs).superRefine(
  (answer, ctx) => {
    const submitted = answer.value !== null;
    const optedOut = answer.noAnswer !== null;
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (submitted && optedOut)
      issue(
        "noAnswer",
        "submitted selections and noAnswer are mutually exclusive",
      );
    if (answer.answered !== (submitted || optedOut))
      issue(
        "answered",
        "answered must reflect submitted selections (including empty) or explicit opt-out",
      );
    if (!submitted && answer.selected.length)
      issue(
        "selected",
        "unanswered or opted-out snapshots must have empty selected",
      );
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
  },
);
/** @public */
export type CheckboxAnswer = z.infer<typeof CheckboxAnswerSchema>;

/** Validate a worked/submitted snapshot against already resolved visible choices.
 * Does not evaluate expressions, render, collect traces or resolve labels. Pending
 * snapshots remain legal; hosts decide when a response is required and evaluate
 * custom predicates on non-opt-out submitted values.
 * @public */
export function checkboxAnswerSchemaFor(
  resource: Pick<CheckboxResource, "min" | "max" | "noAnswer" | "optional">,
  visibleChoices: ReadonlyArray<import("../shared/choice.ts").Choice>,
) {
  const resolvedChoices = z.array(ChoiceSchema).parse(visibleChoices);
  const keys = resolvedChoices.map(
    (choice) => `${typeof choice.value}:${JSON.stringify(choice.value)}`,
  );
  if (new Set(keys).size !== keys.length)
    throw new Error("resolved choice values must be unique by type and value");
  const count = checkboxBoundsSchema.parse(resource);
  return CheckboxAnswerSchema.superRefine((answer, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });
    if (answer.noAnswer !== null) {
      if (answer.noAnswer !== resource.noAnswer?.code)
        issue(["noAnswer"], "opt-out code must match configuration");
      return;
    }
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
      if (choice.otherSpecify?.required && !selected.otherText?.trim())
        issue(
          ["selected", i, "otherText"],
          "selected choice requires nonempty other text",
        );
      if (!choice.otherSpecify?.entryTrace && selected.entryTrace !== null)
        issue(
          ["selected", i, "entryTrace"],
          "trace samples require an enabled trace on the selected choice",
        );
    }
  });
}
