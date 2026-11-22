/**
 * `terminate` — ends the survey with a declared `outcome`.
 *
 *     terminate "S1_out" {
 *       when    = S1.value < 18
 *       outcome = underage
 *     }
 *
 * `outcome` names the outcome (a reference, not a quoted string) and is
 * required. `message`, when given, replaces the outcome's closing message
 * for this exit only. Without `when` the terminate ends every respondent
 * who reaches it.
 */
import { z } from "zod";
import { ANNOTATION_FIELDS } from "../shared/annotations.ts";
import { ContentSchema } from "../shared/content.ts";
import { expressionField } from "../shared/expression.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import { readNameReference } from "../shared/name-reference.ts";
import { defineResource } from "./definition.ts";
import { checkOutcomeReference } from "./outcome.ts";

export const TerminateResourceSchema = z.object({
  kind: z.literal("terminate"),
  name: IdentifierSchema,
  when: expressionField("boolean").optional(),
  /** The declared `outcome` this exit ends with, by name. */
  outcome: IdentifierSchema,
  /** Replaces the outcome's closing message for this exit. Translatable. */
  message: ContentSchema.optional(),
  ...ANNOTATION_FIELDS,
});
export type TerminateResource = z.infer<typeof TerminateResourceSchema>;

export const terminateKind = defineResource<TerminateResource>({
  kind: "terminate",
  schema: TerminateResourceSchema,
  description:
    "Ends the survey with the declared `outcome` it names (required, a reference). Optional `when` limits who it ends; optional `message` replaces the outcome's closing message for this exit.",
  authoring: "named",
  members: {},
  toHcl(resource, ctx) {
    return ctx.block(
      Object.entries(resource)
        .filter(
          ([key, value]) =>
            key !== "kind" && key !== "name" && value !== undefined,
        )
        .map(([key, value]) =>
          key === "outcome"
            ? ctx.expression(key, resource.outcome)
            : ctx.attribute(key, value),
        ),
    );
  },
  fromHcl(label, body, ctx) {
    const when = ctx.unwrapRuntimeExpression(body["when"], "when");
    const message = ctx.readContent(body["message"]);
    return {
      kind: "terminate",
      name: label!,
      ...(when !== undefined ? { when } : {}),
      ...(body["outcome"] !== undefined
        ? {
            outcome: readNameReference(
              body["outcome"],
              "outcome",
              "a declared outcome",
              "screenedOut",
            ),
          }
        : {}),
      ...(message !== undefined ? { message } : {}),
    } as TerminateResource;
  },
  verify(resource, ctx) {
    checkOutcomeReference(
      resource.outcome,
      `${ctx.path}.outcome`,
      ctx.scope,
      ctx.emit,
      { owner: "`terminate.outcome`" },
    );
    ctx.scope.declared.set(resource.name, "terminate");
  },
});
