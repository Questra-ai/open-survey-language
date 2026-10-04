import { z } from "zod";
import { IdentifierSchema } from "../shared/identifier.ts";
import { DocSpanSchema } from "../shared/doc-span.ts";
import {
  resourceReferenceSchema,
  readResourceReference,
} from "../shared/resource-reference.ts";
import { defineResource } from "./definition.ts";
/** @public */
export const PageResourceSchema = z
  .object({
    kind: z.literal("page"),
    name: IdentifierSchema,
    after: resourceReferenceSchema("page", "order").optional(),
    source: DocSpanSchema.optional(),
    minDwellSeconds: z.number().int().nonnegative().optional(),
  })
  .strict();
/** @public */
export type PageResource = z.infer<typeof PageResourceSchema>;
export const pageKind = defineResource<PageResource>({
  kind: "page",
  schema: PageResourceSchema,
  authoring: "named",
  description:
    "Declared page. Resources reference it with page = Name; optional after = Other declares static ordering.",
  members: {},
  outputPolicy: "closed",
  fromHcl(name, body, ctx) {
    return PageResourceSchema.parse({
      ...(ctx.mapValue(body) as Record<string, unknown>),
      kind: "page",
      name: name!,
      ...(body.after !== undefined
        ? { after: readResourceReference(body.after, "page") }
        : {}),
      ...(body.source !== undefined
        ? { source: DocSpanSchema.parse(ctx.mapValue(body.source)) }
        : {}),
      ...(body.minDwellSeconds !== undefined
        ? { minDwellSeconds: ctx.mapValue(body.minDwellSeconds) as number }
        : {}),
    });
  },
});
