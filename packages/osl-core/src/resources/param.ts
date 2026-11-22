/**
 * `param` — a value known about the respondent before they answer anything,
 * supplied from outside (on the survey's link, for example). How the value
 * is delivered is the host's business; the element's name is the name.
 *
 *     param "region" {
 *       type    = "text"
 *       default = "unknown"
 *       choices = [
 *         { value = "us", label = "United States" },
 *         { value = "uk", label = "United Kingdom" }
 *       ]
 *     }
 *
 * `type` is `text`, `number`, `date` or `time`, with `integer = true` on a
 * number. `choices` labels the values; `default` is used when no value is
 * supplied. Nothing is shown and nobody answers.
 */
import { z } from "zod";
import { ANNOTATION_FIELDS } from "../shared/annotations.ts";
import { expressionField } from "../shared/expression.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import {
  LabelledValueSchema,
  readValueLabels,
  valueLabelsSchema,
} from "../shared/value-labels.ts";
import { unanswered, type ValueType } from "../expressions/value-types.ts";
import { parseExpression } from "../expressions/parse.ts";
import { defineResource } from "./definition.ts";

export const ParamTypeSchema = z.enum(["text", "number", "date", "time"]);
export type ParamType = z.infer<typeof ParamTypeSchema>;

export const ParamResourceSchema = z
  .object({
    kind: z.literal("param"),
    name: IdentifierSchema,
    type: ParamTypeSchema,
    /** Whole numbers only. Only with `type = "number"`. */
    integer: z.boolean().optional(),
    /** Used when no value is supplied. */
    default: expressionField("resourceValue").optional(),
    /** Labels for the values the param can take. */
    choices: valueLabelsSchema(z.union([z.string(), z.number()])).optional(),
    ...ANNOTATION_FIELDS,
  })
  .superRefine((param, ctx) => {
    if (param.integer !== undefined && param.type !== "number")
      ctx.addIssue({
        code: "custom",
        path: ["integer"],
        message: '`integer` applies only to a param with `type = "number"`',
      });
    param.choices?.forEach((choice, i) => {
      if (!paramAccepts(param, choice.value))
        ctx.addIssue({
          code: "custom",
          path: ["choices", i, "value"],
          message: `choice value ${JSON.stringify(choice.value)} is not a ${param.integer ? "whole number" : param.type === "number" ? "number" : "string"}, as \`type = "${param.type}"\` requires`,
        });
    });
  });
export type ParamResource = z.infer<typeof ParamResourceSchema>;

function paramAccepts(
  param: Pick<ParamResource, "type" | "integer">,
  value: string | number,
): boolean {
  if (param.type !== "number") return typeof value === "string";
  return (
    typeof value === "number" && (!param.integer || Number.isInteger(value))
  );
}

function paramValueType(param: ParamResource): ValueType {
  return param.type === "number"
    ? param.integer
      ? "integer"
      : "number"
    : "string";
}

const members = {
  value: {
    schema: z.union([z.string(), z.number()]).nullable(),
    description:
      "The supplied value, or the `default` when none was supplied; null when neither exists.",
    example: 'region.value == "uk"',
    type: (param: ParamResource) =>
      param.default === undefined
        ? unanswered(paramValueType(param))
        : paramValueType(param),
  },
  supplied: {
    schema: z.boolean(),
    description:
      "True when a value was supplied from outside; false when the `default` was used or nothing arrived.",
    example: "panelId.supplied",
  },
  selected: {
    schema: LabelledValueSchema.nullable(),
    description:
      "The declared choice whose value the param holds, as `{ value, label }`; null when it holds none. Only on a param that declares `choices`.",
    example: "region.selected.label",
    availability: {
      when: (param: ParamResource) => param.choices !== undefined,
      otherwise: "a param has `.selected` only where it declares `choices`",
    },
  },
};

export const paramKind = defineResource<ParamResource>({
  kind: "param",
  schema: ParamResourceSchema,
  description:
    "A value supplied from outside before the respondent answers anything. `type` is `text`, `number`, `date` or `time` (`integer = true` on a number); optional `choices` label the values and `default` is used when nothing is supplied. Exposes `.value`, `.supplied` and, with `choices`, `.selected`.",
  authoring: "named",
  members,
  fromHcl(label, body, ctx) {
    const type = ctx.stripInterp(body["type"]);
    const integer = ctx.stripInterp(body["integer"]);
    const dflt = ctx.unwrapRuntimeExpression(body["default"], "default");
    const choices = readValueLabels(body["choices"], `param "${label}"`, ctx);
    return {
      kind: "param",
      name: label!,
      ...(type !== undefined ? { type } : {}),
      ...(integer !== undefined ? { integer } : {}),
      ...(dflt !== undefined ? { default: dflt } : {}),
      ...(choices !== undefined ? { choices } : {}),
    } as ParamResource;
  },
  verify(resource, ctx) {
    // A literal default must be one of the declared values.
    const parsed =
      resource.default !== undefined && resource.choices !== undefined
        ? parseExpression(resource.default)
        : undefined;
    if (parsed?.ok && parsed.node.t === "lit") {
      const literal = parsed.node.v;
      if (!resource.choices!.some((choice) => choice.value === literal))
        ctx.emit({
          path: `${ctx.path}.default`,
          level: "low",
          reason: `default ${JSON.stringify(literal)} is not one of the declared choices of param "${resource.name}"`,
        });
    }
    ctx.scope.declared.set(resource.name, "param");
  },
});
