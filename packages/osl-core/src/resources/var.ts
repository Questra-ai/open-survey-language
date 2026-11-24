/**
 * `var` — a value worked out from other answers. It asks nothing and shows
 * nothing.
 *
 *     var "isAdult" {
 *       expression = S1.value >= 18
 *     }
 *
 *     var "ageBand" {
 *       expression = S1.value < 35 ? 1 : S1.value < 55 ? 2 : 3
 *       choices = [
 *         { value = 1, label = "18 to 34" },
 *         { value = 2, label = "35 to 54" },
 *         { value = 3, label = "55 and over" }
 *       ]
 *     }
 *
 * Every var has an `expression`. It may produce a single value, a list or a
 * record (a whole table row, for example). `type` is optional: inferred from
 * the expression when left out, checked against it when given. `choices`
 * only adds labels to the values the var can hold.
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
import {
  arrayType,
  elementType,
  inferExpressionType,
  unanswered,
  valueTypeAssignable,
  valueTypeOf,
  formatValueType,
  type ValueType,
} from "../expressions/value-types.ts";
import { STANDARD_FUNCTIONS } from "../expressions/functions.ts";
import { schemaValueType } from "../shared/schema-value-type.ts";
import { defineResource } from "./definition.ts";

/** The type names a `var` may declare. Lists and records are inferred. */
export const VarTypeSchema = z.enum([
  "text",
  "number",
  "boolean",
  "date",
  "time",
]);
export type VarType = z.infer<typeof VarTypeSchema>;

export const VarResourceSchema = z.object({
  kind: z.literal("var"),
  name: IdentifierSchema,
  /** Checked against the expression; inferred from it when omitted. */
  type: VarTypeSchema.optional(),
  expression: expressionField("resourceValue"),
  /** Labels for the values the var can hold. */
  choices: valueLabelsSchema(
    z.union([z.string(), z.number(), z.boolean()]),
  ).optional(),
  ...ANNOTATION_FIELDS,
});
export type VarResource = z.infer<typeof VarResourceSchema>;

/** The value type a declared `type` names. */
export function varTypeValueType(type: VarType): ValueType {
  return type === "number"
    ? "number"
    : type === "boolean"
      ? "boolean"
      : "string";
}

const LABELLED = schemaValueType(LabelledValueSchema);

const members = {
  value: {
    schema: z.unknown(),
    description:
      "The value the expression produces: a single value, a list or a record. Its type is the declared `type`, or the expression's own type when `type` is left out; null as well when the expression may give null, as from an unanswered question.",
    example: "isAdult.value",
    type: (
      resource: VarResource,
      context: { expression(source: string): ValueType },
    ) => {
      const own = context.expression(resource.expression);
      if (resource.type === undefined) return own;
      // A declared type names the value; null still passes through it.
      const declared = varTypeValueType(resource.type);
      return mayBeNull(own) ? unanswered(declared) : declared;
    },
  },
  selected: {
    schema: z.union([
      LabelledValueSchema.nullable(),
      z.array(LabelledValueSchema),
    ]),
    description:
      "The declared choice for the value the var holds, as `{ value, label }` (null when it holds none); for a var that holds a list, the declared choices for its values, in list order. Only on a var that declares `choices`.",
    example: "ageBand.selected.label",
    type: (
      resource: VarResource,
      context: { expression(source: string): ValueType },
    ) => {
      const value =
        resource.type !== undefined
          ? varTypeValueType(resource.type)
          : context.expression(resource.expression);
      return isListType(value) ? arrayType(LABELLED) : unanswered(LABELLED);
    },
    availability: {
      when: (resource: VarResource) => resource.choices !== undefined,
      otherwise: "a var has `.selected` only where it declares `choices`",
    },
  },
};

export const varKind = defineResource<VarResource>({
  kind: "var",
  schema: VarResourceSchema,
  description:
    "A value worked out by `expression` (a single value, a list or a record). Optional `type` (`text`, `number`, `boolean`, `date` or `time`) is checked against the expression and inferred when left out; optional `choices` label its values. Exposes `.value` and, with `choices`, `.selected`.",
  authoring: "named",
  members,
  fromHcl(label, body, ctx) {
    const type = ctx.stripInterp(body["type"]);
    const expression = ctx.unwrapRuntimeExpression(
      body["expression"],
      "expression",
    );
    const choices = readValueLabels(body["choices"], `var "${label}"`, ctx);
    return {
      kind: "var",
      name: label!,
      ...(type !== undefined ? { type } : {}),
      ...(expression !== undefined ? { expression } : {}),
      ...(choices !== undefined ? { choices } : {}),
    } as VarResource;
  },
  verify(resource, ctx) {
    // Choice values must be values the var can hold.
    if (resource.choices !== undefined) {
      const value =
        resource.type !== undefined
          ? varTypeValueType(resource.type)
          : ctx.expressionType(resource.expression);
      const entry = isListType(value) ? elementType(value) : value;
      resource.choices.forEach((choice, i) => {
        if (!valueTypeAssignable(valueTypeOf(choice.value), entry))
          ctx.emit({
            path: `${ctx.path}.choices[${i}].value`,
            level: "low",
            reason: `choice value ${JSON.stringify(choice.value)} is not a value var "${resource.name}" can hold (${formatValueType(entry)})`,
          });
      });
    }
    ctx.scope.declared.set(resource.name, "var");
  },
});

/** Whether a type may be null: null itself, or a union that holds it. */
function mayBeNull(type: ValueType): boolean {
  return (
    type === "null" ||
    (typeof type === "object" &&
      type.type === "union" &&
      type.options.includes("null"))
  );
}

function isListType(type: ValueType): boolean {
  if (typeof type !== "object") return false;
  if (type.type === "array") return true;
  if (type.type === "union") {
    const options = type.options.filter((option) => option !== "null");
    return options.length > 0 && options.every(isListType);
  }
  return false;
}

/**
 * Whether a var holds a list, judged from its expression alone (without the
 * types of the elements it reads). Used where no type environment exists.
 */
export function varHoldsList(resource: VarResource): boolean {
  return isListType(
    inferExpressionType(resource.expression, {
      resolve: () => "any",
      call(name, args) {
        const fn = STANDARD_FUNCTIONS.find((fn) => fn.name === name);
        return typeof fn?.resultType === "function"
          ? fn.resultType(args)
          : (fn?.resultType ?? "any");
      },
    }),
  );
}
