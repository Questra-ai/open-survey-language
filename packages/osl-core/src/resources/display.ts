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
import type { ResourceKindSpec } from "./registry.ts";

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

export const displayKind: ResourceKindSpec<DisplayResource> = {
  kind: "display",
  schema: DisplayResourceSchema,
  description:
    "Display-only block. Renders Markdown content; binds no value but is referenceable as `<name>.presented`.",
  authoring: "named",
  exposes: { presented: true, value: false, answered: false },
  fromHcl(label, body, ctx) {
    return {
      kind: "display",
      name: label!,
      content: ctx.readContent(body["content"]) ?? "",
      ...ctx.readResourceTags(body),
    };
  },
  verify(resource, ctx) {
    if (resource.when !== undefined) {
      ctx.checkExpressionScope(resource.when, `${ctx.path}.when`);
    }
    ctx.checkPipeReferences(resource.content, `${ctx.path}.content`);
    ctx.checkContentMarkup(resource.content, `${ctx.path}.content`);
    ctx.scope.declared.set(resource.name, "display");
  },
};
