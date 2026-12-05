/**
 * `display` — display-only block (Markdown content, no answer).
 *
 * Named so it can be referenced via `<name>.presented` from downstream
 * `when` expressions.
 */
import { z } from "zod";
import { ContentSchema, type Content } from "../shared/content.ts";
import { type Identifier, IdentifierSchema } from "../shared/identifier.ts";
import {
  ELEMENT_FIELDS,
  type ElementFields,
} from "../shared/element-fields.ts";
import { defineResource } from "./definition.ts";

export const DisplayResourceSchema = z.object({
  kind: z.literal("display"),
  name: IdentifierSchema,
  content: ContentSchema,
  ...ELEMENT_FIELDS,
});
export type DisplayResource = {
  kind: "display";
  name: Identifier;
  content: Content;
} & ElementFields;

const members = {
  presented: {
    schema: z.boolean(),
    description:
      "True when the display was shown to the respondent: execution reached it and its `when` held.",
    example: "intro.presented",
  },
  elapsedSeconds: {
    schema: z.number().nonnegative().nullable(),
    description:
      "Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted.",
    example: "intro.elapsedSeconds",
  },
};

export const displayKind = defineResource<DisplayResource>({
  kind: "display",
  schema: DisplayResourceSchema,
  description:
    "Shows Markdown `content` and collects nothing. Exposes `.presented` and `.elapsedSeconds`.",
  authoring: "named",
  members,
  fromHcl(label, body, ctx) {
    return {
      kind: "display",
      name: label!,
      content: ctx.readContent(body["content"]) ?? "",
      ...ctx.readElementFields(body),
    };
  },
  verify(resource, ctx) {
    ctx.scope.declared.set(resource.name, "display");
  },
});
