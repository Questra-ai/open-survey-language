/**
 * `numberList` — several number answers under one prompt, with no labels of
 * their own.
 *
 * Authored as `numberList "<Name>" { prompt = "...", maxEntries = 6, integer = true }`.
 * `maxEntries` is how many answers can be given and is required; `minEntries`
 * is how many must be given and defaults to 1. `integer`, `min` and `max` apply
 * to each answer, as on `number`.
 */
import { z } from "zod";
import { IdentifierSchema } from "../shared/identifier.ts";
import { arrayType, unanswered } from "../expressions/value-types.ts";
import { defineResource } from "./definition.ts";
import {
  checkEntryCounts,
  checkNumericBounds,
  LIST_COUNT_FIELDS,
  NUMBER_LIMIT_FIELDS,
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
    ...NUMBER_LIMIT_FIELDS,
  })
  .superRefine((value, ctx) => {
    checkEntryCounts(value, ctx);
    checkNumericBounds(value, ctx);
  });

/** @public */
export type NumberListResource = z.infer<typeof NumberListResourceSchema>;

export const numberListKind = defineResource<NumberListResource>({
  kind: "numberList",
  schema: NumberListResourceSchema,
  description:
    "Several number answers under one prompt, from minEntries (default 1) to maxEntries entries, each between min and max.",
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
    if (body.maxEntries === undefined)
      throw new Error(`numberList "${name}" requires maxEntries`);
    return {
      kind: "numberList",
      name,
      ...readTypedInputFields("numberList", name, body, ctx, [
        "minEntries",
        "maxEntries",
        "integer",
        "min",
        "max",
      ]),
    } as NumberListResource;
  },
  verify(resource, ctx) {
    verifyTypedInput(resource, ctx, { family: "numberList" });
  },
});
