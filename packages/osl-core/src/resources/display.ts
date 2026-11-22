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
  RESOURCE_TAG_FIELDS,
  type ResourceTags,
} from "../shared/resource-tags.ts";
import { defineResource } from "./definition.ts";

export const DisplayResourceSchema = z.object({
  kind: z.literal("display"),
  name: IdentifierSchema,
  content: ContentSchema,
  ...RESOURCE_TAG_FIELDS,
});
export type DisplayResource = {
  kind: "display";
  name: Identifier;
  content: Content;
} & ResourceTags;

const members = {
  presented: {
    schema: z.boolean(),
    description:
      "True when the display was shown to the respondent: execution reached it and its `when` held.",
    example: "intro.presented",
  },
};

export const displayKind = defineResource<DisplayResource>({
  kind: "display",
  schema: DisplayResourceSchema,
  description:
    "Shows Markdown `content` and collects nothing. Exposes `.presented`.",
  authoring: "named",
  members,
  fromHcl(label, body, ctx) {
    return {
      kind: "display",
      name: label!,
      content: ctx.readContent(body["content"]) ?? "",
      ...ctx.readResourceTags(body),
    };
  },
  verify(resource, ctx) {
    ctx.scope.declared.set(resource.name, "display");
  },
});
