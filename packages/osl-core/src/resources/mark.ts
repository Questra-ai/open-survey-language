import { z } from "zod";
import { ELEMENT_FIELDS } from "../shared/element-fields.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import { readNameReference } from "../shared/name-reference.ts";
import { defineResource } from "./definition.ts";
import { checkOutcomeReference } from "./outcome.ts";

/** @public */
export const MarkResourceSchema = z.object({
  kind: z.literal("mark"),
  name: IdentifierSchema,
  outcome: IdentifierSchema,
  ...ELEMENT_FIELDS,
});

/** @public */
export type MarkResource = z.infer<typeof MarkResourceSchema>;

export const markKind = defineResource<MarkResource>({
  kind: "mark",
  schema: MarkResourceSchema,
  description:
    "Records the respondent’s outcome and continues to the next element. Required `outcome` names a built-in or declared outcome. Optional `when` limits who is marked. The outcome persists across close, resume and ordinary finish, and counts once.",
  authoring: "named",
  members: {},
  fromHcl(label, body, ctx) {
    return {
      kind: "mark",
      name: label!,
      ...ctx.readElementFields(body),
      ...(body["outcome"] === undefined
        ? {}
        : {
            outcome: readNameReference(
              body["outcome"],
              "outcome",
              "a built-in or declared outcome",
              "complete",
            ),
          }),
    } as MarkResource;
  },
  verify(resource, ctx) {
    checkOutcomeReference(
      resource.outcome,
      `${ctx.path}.outcome`,
      ctx.scope,
      ctx.emit,
      { owner: "`mark.outcome`" },
    );
    ctx.scope.declared.set(resource.name, "mark");
  },
});
