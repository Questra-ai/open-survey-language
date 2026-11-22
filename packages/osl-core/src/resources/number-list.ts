/**
 * `numberList` — several number answers under one prompt, with no labels of
 * their own.
 *
 * Authored as `numberList "<Name>" { prompt = "...", max = 6, integer = true }`.
 * `max` is how many answers can be given and is required; `min` is how many
 * must be given and defaults to 1. `integer = true` applies to each answer.
 */
import { z } from "zod";
import { IdentifierSchema } from "../shared/identifier.ts";
import { arrayType, unanswered } from "../expressions/value-types.ts";
import { defineResource } from "./definition.ts";
import {
  checkNumericBounds,
  LIST_COUNT_FIELDS,
  numberType,
  readTypedInputFields,
  typedInputFields,
  typedInputMembers,
  verifyTypedInput,
} from "./typed-input.ts";

/** @public */
export const NumberListResourceSchema = z
  .object({
    kind: z.literal("numberList"),
    name: IdentifierSchema,
    ...typedInputFields("numberList", ["required", "range"]),
    ...LIST_COUNT_FIELDS,
    /** Only whole numbers are allowed in each answer. */
    integer: z.boolean().optional(),
  })
  .superRefine((value, ctx) =>
    checkNumericBounds({ min: value.min, max: value.max }, ctx, 1),
  );

/** @public */
export type NumberListResource = z.infer<typeof NumberListResourceSchema>;

export const numberListKind = defineResource<NumberListResource>({
  kind: "numberList",
  schema: NumberListResourceSchema,
  description:
    "Several number answers under one prompt, from min (default 1) to max entries.",
  authoring: "named",
  inputBinding: true,
  members: typedInputMembers<NumberListResource>(
    {
      schema: z.array(z.number()).nullable(),
      description:
        "The answers given, in order, with blanks left out; null before submission or on opt-out. Integers when integer = true.",
      example: "ages.value",
      type: (resource) => unanswered(arrayType(numberType(resource))),
    },
    "ages",
  ),
  fromHcl(label, body, ctx) {
    const name = label!;
    if (body.max === undefined)
      throw new Error(`numberList "${name}" requires max`);
    return {
      kind: "numberList",
      name,
      ...readTypedInputFields("numberList", name, body, ctx, [
        "min",
        "max",
        "integer",
      ]),
    } as NumberListResource;
  },
  verify(resource, ctx) {
    verifyTypedInput(resource, ctx, { family: "numberList" });
  },
});
