/**
 * What the research questions (`maxdiff`, `conjoint`, `textHighlight`) share:
 * the question fields each one accepts, picked one by one, a list of labelled
 * values written out or produced by an expression, and the `answered` and
 * `presented` outputs.
 */
import { z } from "zod";
import { promptOutput } from "./prompt-output.ts";
import { ChoiceValueSchema } from "../shared/choice.ts";
import { choiceSourceSchema } from "../shared/choice-source.ts";
import { ContentSchema } from "../shared/content.ts";
import { ELEMENT_FIELDS } from "../shared/element-fields.ts";
import { INPUT_FIELDS, readInputFields } from "../shared/input-fields.ts";
import { memberType } from "../expressions/value-types.ts";
import type { ValueType } from "../expressions/value-types.ts";
import { choiceSourceType } from "../shared/answer-types.ts";
import type { OutputContext } from "../expressions/resource-types.ts";
import {
  messagesSchema,
  readMessages,
  type MessageKey,
} from "./typed-input.ts";
import type { HclMapContext, VerifyContext } from "./registry.ts";

/** Fields of a question that is always answered when shown: no `optional`. */
export function researchQuestionFields(
  kind: string,
  messageKeys: readonly MessageKey[],
) {
  return {
    prompt: ContentSchema.refine(
      (text) => text.trim().length > 0,
      `${kind}.prompt must contain nonempty content`,
    ),
    instructions: INPUT_FIELDS.instructions,
    validation: INPUT_FIELDS.validation,
    confirmation: INPUT_FIELDS.confirmation,
    messages: messagesSchema(messageKeys).optional(),
    ...ELEMENT_FIELDS,
  };
}

/** HCL → IR for `prompt`, `instructions`, `validation`, `confirmation`, `messages` and the element fields. */
export function readResearchQuestionFields(
  kind: string,
  name: string,
  body: Record<string, unknown>,
  ctx: HclMapContext,
): Record<string, unknown> {
  if (body.prompt === undefined)
    throw new Error(`${kind} "${name}" requires prompt`);
  const { prompt, instructions, validation, confirmation } = readInputFields(
    kind,
    name,
    {
      prompt: body.prompt,
      instructions: body.instructions,
      ...(body.validation !== undefined ? { validation: body.validation } : {}),
      ...(body.confirmation !== undefined
        ? { confirmation: body.confirmation }
        : {}),
    },
    ctx,
  );
  return {
    prompt,
    ...(instructions !== undefined ? { instructions } : {}),
    ...(validation !== undefined ? { validation } : {}),
    ...(confirmation !== undefined ? { confirmation } : {}),
    ...(body.messages !== undefined
      ? { messages: readMessages(body.messages, ctx) }
      : {}),
    ...ctx.readElementFields(body),
  };
}

/** One entry of a labelled list: a value and the label a respondent reads. */
export const LabelledValueSchema = z
  .object({ value: ChoiceValueSchema, label: ContentSchema })
  .strict();

/** A list of labelled values, written out or produced by an expression. */
export function labelledListSchema(owner: string) {
  return choiceSourceSchema(
    z
      .array(LabelledValueSchema)
      .min(1)
      .superRefine((entries, ctx) => {
        const seen = new Set<string>();
        entries.forEach((entry, i) => {
          const key = `${typeof entry.value}:${JSON.stringify(entry.value)}`;
          if (seen.has(key))
            ctx.addIssue({
              code: "custom",
              path: [i, "value"],
              message: `${owner} values must be unique by type and value`,
            });
          seen.add(key);
        });
      }),
  );
}

export type LabelledList =
  | { kind: "static"; choices: Array<z.infer<typeof LabelledValueSchema>> }
  | { kind: "expression"; expression: string };

/** HCL → IR for a labelled list: `[{ value, label }, …]` or an expression. */
export function readLabelledList(
  raw: unknown,
  owner: string,
  attribute: string,
  ctx: HclMapContext,
): LabelledList {
  if (raw === undefined) throw new Error(`${owner} requires \`${attribute}\``);
  return ctx.mapChoiceEntries(raw, {
    owner,
    attribute,
    omit: ["locked", "exclusive", "terminate", "otherSpecify", "when"],
  }) as LabelledList;
}

/** The record one entry of a labelled list is read as: `{ value, label }`. */
export function labelledValueType(
  list: LabelledList,
  ctx: OutputContext,
): ValueType {
  return {
    type: "object",
    fields: {
      value: memberType(choiceSourceType(list, ctx), "value"),
      label: "string",
    },
  };
}

/** `{ value, label }` or null. */
export const NullableLabelledValueSchema = z
  .object({ value: ChoiceValueSchema, label: z.string() })
  .strict()
  .nullable();

/** `answered`, `presented` and `elapsedSeconds`. */
export function researchQuestionStatus(name: string) {
  return { prompt: promptOutput(name), ...responseStatus(name) };
}

export function responseStatus(name: string) {
  return {
    answered: {
      schema: z.boolean(),
      description: "An answer was submitted.",
      example: `${name}.answered`,
    },
    presented: {
      schema: z.boolean(),
      description: "Execution presented this element.",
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

/** Declares the question in scope and visits its validation and confirmation rules. */
export function verifyResearchQuestion(
  resource: {
    kind: string;
    name: string;
    validation?: unknown[];
    confirmation?: unknown[];
  },
  ctx: VerifyContext,
): void {
  ctx.scope.declared.set(
    resource.name,
    resource.kind as Parameters<typeof ctx.scope.declared.set>[1],
  );
  for (const [i] of (resource.validation ?? []).entries())
    ctx.visit(`${ctx.path}.validation[${i}]`);
  for (const [i] of (resource.confirmation ?? []).entries())
    ctx.visit(`${ctx.path}.confirmation[${i}]`);
}

/** IR → HCL with the labelled list `field` as written: a list or an expression. */
export function labelledListToHcl(field: string) {
  return (
    resource: Record<string, unknown>,
    ctx: {
      attribute(name: string, value: unknown): string;
      expression(name: string, source: string): string;
      block(parts: string[]): string;
    },
  ) =>
    ctx.block(
      Object.entries(resource)
        .filter(
          ([key, value]) =>
            key !== "kind" && key !== "name" && value !== undefined,
        )
        .map(([key, value]) => {
          if (key !== field) return ctx.attribute(key, value);
          const list = value as LabelledList;
          return list.kind === "expression"
            ? ctx.expression(key, list.expression)
            : ctx.attribute(key, list.choices);
        }),
    );
}
