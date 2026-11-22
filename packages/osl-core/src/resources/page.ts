import { ANNOTATION_FIELDS } from "../shared/annotations.ts";
import { z } from "zod";
import { IdentifierSchema } from "../shared/identifier.ts";
import { RESOURCE_ID_MEMBER } from "../shared/resource-reference.ts";
import { defineResource, outputSchema } from "./definition.ts";

const pageOutputs = {
  [RESOURCE_ID_MEMBER]: {
    schema: IdentifierSchema,
    description:
      "Stable declared page identity, equal to its name. Use pageName.id in page membership (page = pageName.id).",
    example: "intro.id",
  },
};
/** @public */
export const PageOutputSchema = outputSchema(pageOutputs);
/** @public */
export type PageOutput = z.infer<typeof PageOutputSchema>;
/** @public */
export const PageResourceSchema = z
  .object({
    kind: z.literal("page"),
    name: IdentifierSchema,
    ...ANNOTATION_FIELDS,
  })
  .strict();
/** @public */
export type PageResource = z.infer<typeof PageResourceSchema>;
export const pageKind = defineResource<PageResource>({
  kind: "page",
  schema: PageResourceSchema,
  authoring: "named",
  description:
    "Declared page. Elements join it with page = name.id. The page sits in the survey where it is declared.",
  members: pageOutputs,
  fromHcl(name, body, ctx) {
    return PageResourceSchema.parse({
      ...(ctx.mapValue(body) as Record<string, unknown>),
      kind: "page",
      name: name!,
    });
  },
});
