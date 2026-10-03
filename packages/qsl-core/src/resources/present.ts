/**
 * `present` — display-only block (HTML content, no answer).
 *
 * Named so it can be referenced via `<name>.presented` from downstream
 * `when` expressions.
 */
import { z } from "zod";
import {
  ContestedAnnotationsSchema,
  type ContestedAnnotations,
} from "../shared/contested.ts";
import { ContentSchema, type Content } from "../shared/content.ts";
import { type Identifier, IdentifierSchema } from "../shared/identifier.ts";
import {
  RESOURCE_TAG_FIELDS,
  type ResourceTags,
} from "../shared/resource-tags.ts";
import type { ResourceKindSpec } from "./registry.ts";

export const PresentResourceSchema = z.object({
  kind: z.literal("present"),
  name: IdentifierSchema,
  content: ContentSchema,
  contested: ContestedAnnotationsSchema,
  ...RESOURCE_TAG_FIELDS,
});
export type PresentResource = {
  kind: "present";
  name: Identifier;
  content: Content;
  contested?: ContestedAnnotations;
} & ResourceTags;

export const presentKind: ResourceKindSpec<PresentResource> = {
  kind: "present",
  schema: PresentResourceSchema,
  description:
    "Display-only block. Renders HTML content; binds no value but is referenceable as `<name>.presented`.",
  authoring: "named",
  exposes: { presented: true, value: false, answered: false },
  fromHcl(label, body, ctx) {
    return {
      kind: "present",
      name: label!,
      content: ctx.readContent(body["content"]) ?? "",
      ...ctx.readResourceTags(body),
      ...ctx.readContested(body),
    };
  },
  verify(resource, ctx) {
    if (resource.when !== undefined) {
      ctx.checkExpressionScope(resource.when, `${ctx.path}.when`);
    }
    ctx.checkPipeReferences(resource.content, `${ctx.path}.content`);
    ctx.checkHtmlBalance(resource.content, `${ctx.path}.content`);
    ctx.scope.declared.set(resource.name, "present");
  },
};
