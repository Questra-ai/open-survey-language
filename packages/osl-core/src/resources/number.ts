/**
 * `number` — collects a number.
 *
 * Authored as `number "<Name>" { prompt = "...", integer = true, min = 18 }`.
 * `integer = true` allows only whole numbers.
 */
import { z } from "zod";
import { IdentifierSchema } from "../shared/identifier.ts";
import { DisplayTextSchema } from "../shared/translations.ts";
import { unanswered } from "../expressions/value-types.ts";
import { defineResource } from "./definition.ts";
import {
  checkNumericBounds,
  numberType,
  readTypedInputFields,
  typedInputFields,
  typedInputMembers,
  verifyTypedInput,
} from "./typed-input.ts";

/** @public */
export const NumberResourceSchema = z
  .object({
    kind: z.literal("number"),
    name: IdentifierSchema,
    ...typedInputFields("number", ["required", "range"]),
    /** Only whole numbers are allowed. */
    integer: z.boolean().optional(),
    /** Smallest allowed answer. */
    min: z.number().optional(),
    /** Largest allowed answer. */
    max: z.number().optional(),
    /** Wording shown before the box, such as "$". */
    prefix: DisplayTextSchema.optional(),
    /** Wording shown after the box, such as "%". */
    suffix: DisplayTextSchema.optional(),
  })
  .superRefine((value, ctx) => checkNumericBounds(value, ctx));

/** @public */
export type NumberResource = z.infer<typeof NumberResourceSchema>;

export const numberKind = defineResource<NumberResource>({
  kind: "number",
  schema: NumberResourceSchema,
  description:
    "Number input. Collects a number, whole when integer = true, between min and max.",
  authoring: "named",
  inputBinding: true,
  members: typedInputMembers<NumberResource>(
    {
      schema: z.number().nullable(),
      description:
        "The submitted number, or null. An integer when integer = true.",
      example: "age.value",
      type: (resource) => unanswered(numberType(resource)),
    },
    "age",
  ),
  fromHcl(label, body, ctx) {
    const name = label!;
    return {
      kind: "number",
      name,
      ...readTypedInputFields("number", name, body, ctx, [
        "integer",
        "min",
        "max",
        "prefix",
        "suffix",
      ]),
    } as NumberResource;
  },
  verify(resource, ctx) {
    verifyTypedInput(resource, ctx, { family: "number" });
  },
});
