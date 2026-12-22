/**
 * What `radio`, `checkbox` and `rank` share: a `choices` list written out or
 * produced by an expression, an `order`, the shared question fields,
 * `messages`, and the `choices` and `shown` outputs. Each element adds its own
 * choice settings, answer shape and counts.
 */
import { z } from "zod";
import { promptOutput } from "./prompt-output.ts";
import { ContentSchema } from "../shared/content.ts";
import { INPUT_FIELDS, readInputFields } from "../shared/input-fields.ts";
import { ELEMENT_FIELDS } from "../shared/element-fields.ts";
import {
  ChoiceOrderSchema,
  ChoiceValueSchema,
  type Choice,
  type ChoiceOrder,
  type ChoiceOtherSpecify,
} from "../shared/choice.ts";
import {
  choiceSourceSchema,
  type ChoiceEntriesSource,
} from "../shared/choice-source.ts";
import { choiceEntryType, choiceSourceType } from "../shared/answer-types.ts";
import {
  arrayType,
  memberType,
  unionType,
} from "../expressions/value-types.ts";
import type { OutputContext } from "../expressions/resource-types.ts";
import type { HclMapContext } from "./registry.ts";
import {
  messagesSchema,
  readMessages,
  type MessageKey,
} from "./typed-input.ts";

export type ChoiceQuestionKind = "radio" | "checkbox" | "rank";

/**
 * The built-in failures each choice question can have: no answer
 * (`required`), and on the elements with a count limit, a count outside
 * `min`/`max` (`range`).
 */
const CHOICE_MESSAGE_KEYS: Record<ChoiceQuestionKind, readonly MessageKey[]> = {
  radio: ["required"],
  checkbox: ["required", "range"],
  rank: ["required", "range"],
};

/** Fields every choice question has, for its own entries schema. */
export function choiceQuestionFields<L extends z.ZodType>(
  kind: ChoiceQuestionKind,
  entries: L,
) {
  return {
    choices: choiceSourceSchema(entries),
    /** Order of the top-level entries; a group moves as one unit. */
    order: ChoiceOrderSchema.optional(),
    prompt: ContentSchema.refine(
      (text) => text.replace(/<[^>]*>/g, "").trim().length > 0,
      `${kind}.prompt must contain nonempty content`,
    ),
    instructions: INPUT_FIELDS.instructions,
    validation: INPUT_FIELDS.validation,
    confirmation: INPUT_FIELDS.confirmation,
    messages: messagesSchema(CHOICE_MESSAGE_KEYS[kind]).optional(),
    autoSet: INPUT_FIELDS.autoSet,
    default: INPUT_FIELDS.default,
    disabled: INPUT_FIELDS.disabled,
    optional: INPUT_FIELDS.optional,
    ...ELEMENT_FIELDS,
  };
}

type ChoiceQuestionCommon = {
  kind: ChoiceQuestionKind;
  name: string;
  choices: ChoiceEntriesSource;
  order?: ChoiceOrder;
};

/** HCL → IR for the fields every choice question shares. */
export function readChoiceQuestion(
  kind: ChoiceQuestionKind,
  name: string,
  body: Record<string, unknown>,
  ctx: HclMapContext,
  omit: readonly string[],
) {
  if (body.choices === undefined)
    throw new Error(
      `${kind} "${name}" must declare \`choices\`: a list such as \`[{ value = 1, label = "Yes" }]\` or an expression such as \`brands.choices\``,
    );
  if (body.prompt === undefined)
    throw new Error(`${kind} "${name}" requires prompt`);
  const order = ctx.stripInterp(body.order);
  if (order !== undefined && typeof order !== "string")
    throw new Error(
      `${kind} "${name}" order must be one of ${ChoiceOrderSchema.options.map((o) => `"${o}"`).join(", ")}`,
    );
  const fields = readInputFields(kind, name, body, ctx);
  return {
    ...fields,
    choices: ctx.mapChoiceEntries(body.choices, {
      owner: `${kind} "${name}"`,
      omit,
    }),
    ...(order !== undefined ? { order: order as ChoiceOrder } : {}),
    ...(body.messages !== undefined
      ? { messages: readMessages(body.messages, ctx) }
      : {}),
    ...ctx.readElementFields(body),
  };
}

/** IR → HCL: `choices` as written. */
export function choiceQuestionToHcl(
  resource: ChoiceQuestionCommon,
  ctx: {
    attribute(name: string, value: unknown): string;
    expression(name: string, source: string): string;
    block(parts: string[]): string;
  },
) {
  return ctx.block(
    Object.entries(resource)
      .filter(
        ([key, value]) =>
          key !== "kind" && key !== "name" && value !== undefined,
      )
      .map(([key, value]) => {
        if (key === "choices")
          return resource.choices.kind === "expression"
            ? ctx.expression("choices", resource.choices.expression)
            : ctx.attribute(key, resource.choices.choices);
        return ctx.attribute(key, value);
      }),
  );
}

/** Whether picking this choice requires nonempty write-in text: true for an
 * `otherSpecify` choice unless it is written `{ required = false }`.
 * @public */
export function otherSpecifyRequired(choice: {
  otherSpecify?: ChoiceOtherSpecify | undefined;
}): boolean {
  return (
    choice.otherSpecify !== undefined && choice.otherSpecify.required !== false
  );
}

/** The record a picked choice is read as: `{ value, label, otherText }`. */
export const SelectedChoiceSchema = z
  .object({
    value: ChoiceValueSchema,
    label: z.string(),
    otherText: z.string().nullable(),
  })
  .strict();

export function selectedChoiceType(
  resource: ChoiceQuestionCommon,
  ctx: OutputContext,
) {
  return {
    type: "object" as const,
    fields: {
      value: memberType(choiceSourceType(resource.choices, ctx), "value"),
      label: "string" as const,
      otherText: unionType("string", "null"),
    },
  };
}

export function choiceValueType(
  resource: ChoiceQuestionCommon,
  ctx: OutputContext,
) {
  return memberType(choiceSourceType(resource.choices, ctx), "value");
}

/** `choices`, `shown`, `answered`, `presented` and `elapsedSeconds`, for the element's own schemas. */
export function choiceQuestionOutputs<
  R extends ChoiceQuestionCommon,
  E extends z.ZodType,
  C extends z.ZodType<Choice>,
>(name: string, entries: E, choice: C) {
  return {
    choices: {
      schema: entries,
      description:
        "Its choices and groups in the order written, with their settings. No respondent state.",
      example: `${name}.choices`,
      type: (resource: R, ctx: OutputContext) =>
        arrayType(choiceEntryType(resource.choices, ctx)),
    },
    shown: {
      schema: z.array(choice),
      description:
        "Its choices in the order this respondent saw them, groups opened in place; [] when it was not presented.",
      example: `${name}.shown`,
      type: (resource: R, ctx: OutputContext) =>
        arrayType(choiceSourceType(resource.choices, ctx)),
    },
    prompt: promptOutput(name),
    answered: {
      schema: z.boolean(),
      description: "An answer was submitted.",
      example: `${name}.answered`,
    },
    presented: {
      schema: z.boolean(),
      description:
        "Execution presented this element; false also permits an auto-set answer.",
      example: `${name}.presented`,
    },
    elapsedSeconds: {
      schema: z.number().nonnegative().nullable(),
      description:
        "Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted.",
      example: `${name}.elapsedSeconds`,
    },
  };
}
