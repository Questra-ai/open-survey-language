/**
 * `text` — collects a string.
 *
 * Authored as `text "<Name>" { prompt = "...", maxLength = 120 }`. A box sized
 * for a paragraph is presentation, written as the annotation
 * `"osl/multiline" = true`; an input mask is the annotation `"osl/mask"`.
 */
import { z } from "zod";
import { IdentifierSchema } from "../shared/identifier.ts";
import { defineResource } from "./definition.ts";
import {
  checkLengthBounds,
  readTypedInputFields,
  TEXT_LIMIT_FIELDS,
  typedInputFields,
  typedInputMembers,
  verifyTypedInput,
} from "./typed-input.ts";

/** @public */
export const TextResourceSchema = z
  .object({
    kind: z.literal("text"),
    name: IdentifierSchema,
    ...typedInputFields("text", ["required", "length", "format"]),
    ...TEXT_LIMIT_FIELDS,
  })
  .superRefine(checkLengthBounds);

/** @public */
export type TextResource = z.infer<typeof TextResourceSchema>;

export const textKind = defineResource<TextResource>({
  kind: "text",
  schema: TextResourceSchema,
  description:
    "Text input. Collects a string, limited by minLength, maxLength, format and pattern.",
  authoring: "named",
  inputBinding: true,
  members: typedInputMembers<TextResource>(
    {
      schema: z.string().nullable(),
      description: "The submitted text, or null.",
      example: "city.value",
    },
    "city",
  ),
  fromHcl(label, body, ctx) {
    const name = label!;
    return {
      kind: "text",
      name,
      ...readTypedInputFields("text", name, body, ctx, [
        "minLength",
        "maxLength",
        "format",
        "pattern",
      ]),
    } as TextResource;
  },
  verify(resource, ctx) {
    verifyTypedInput(resource, ctx, { family: "text" });
  },
});
