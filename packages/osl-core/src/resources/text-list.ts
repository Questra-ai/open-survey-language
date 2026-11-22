/**
 * `textList` — several text answers under one prompt, with no labels of their
 * own.
 *
 * Authored as `textList "<Name>" { prompt = "...", minEntries = 1, maxEntries = 3 }`.
 * `maxEntries` is how many answers can be given and is required; `minEntries`
 * is how many must be given and defaults to 1. `minLength`, `maxLength`,
 * `format` and `pattern` apply to each answer.
 */
import { z } from "zod";
import { IdentifierSchema } from "../shared/identifier.ts";
import { defineResource } from "./definition.ts";
import {
  checkEntryCounts,
  checkLengthBounds,
  LIST_COUNT_FIELDS,
  readTypedInputFields,
  TEXT_LIMIT_FIELDS,
  typedInputFields,
  typedInputMembers,
  verifyTypedInput,
} from "./typed-input.ts";

/** @public */
export const TextListResourceSchema = z
  .object({
    kind: z.literal("textList"),
    name: IdentifierSchema,
    ...typedInputFields("textList", ["required", "length", "format"]),
    ...LIST_COUNT_FIELDS,
    ...TEXT_LIMIT_FIELDS,
  })
  .superRefine((value, ctx) => {
    checkEntryCounts(value, ctx);
    checkLengthBounds(value, ctx);
  });

/** @public */
export type TextListResource = z.infer<typeof TextListResourceSchema>;

export const textListKind = defineResource<TextListResource>({
  kind: "textList",
  schema: TextListResourceSchema,
  description:
    "Several text answers under one prompt, from minEntries (default 1) to maxEntries entries.",
  authoring: "named",
  inputBinding: true,
  members: typedInputMembers<TextListResource>(
    {
      schema: z.array(z.string()).nullable(),
      description:
        "The answers given, in order, with blanks left out; null before submission or on opt-out.",
      example: "needs.value",
    },
    "needs",
  ),
  fromHcl(label, body, ctx) {
    const name = label!;
    if (body.maxEntries === undefined)
      throw new Error(`textList "${name}" requires maxEntries`);
    return {
      kind: "textList",
      name,
      ...readTypedInputFields("textList", name, body, ctx, [
        "minEntries",
        "maxEntries",
        "minLength",
        "maxLength",
        "format",
        "pattern",
      ]),
    } as TextListResource;
  },
  verify(resource, ctx) {
    verifyTypedInput(resource, ctx, { family: "textList" });
  },
});
