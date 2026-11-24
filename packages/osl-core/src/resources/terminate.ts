/**
 * `terminate` — ends the survey.
 *
 *     terminate "S1_out" {
 *       when    = S1.value < 18
 *       outcome = underage
 *     }
 *
 * `outcome` names the outcome (a reference, not a quoted string). Without
 * one, the terminate ends with the built-in outcome `screenOut`. The closing
 * message is the terminate's own `message`, else the message of the declared
 * outcome it ends with, else the one `metadata.defaultOutcomes` gives the
 * outcome's disposition, else the host's own wording. Without `when` the
 * terminate ends every respondent who reaches it.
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
  /** The outcome this exit ends with, by name; `screenOut` when omitted. */
  outcome: IdentifierSchema.optional(),
  /** Replaces the outcome's closing message for this exit. Translatable. */
  message: ContentSchema.optional(),
  ...ANNOTATION_FIELDS,
});
export type TerminateResource = z.infer<typeof TerminateResourceSchema>;

export const terminateKind = defineResource<TerminateResource>({
  kind: "terminate",
  schema: TerminateResourceSchema,
  description:
    "Ends the survey. Optional `outcome` names the outcome it ends with (a reference); without one it ends with the built-in outcome `screenOut`. Optional `when` limits who it ends; optional `message` replaces the outcome's closing message, or the default one in `metadata.defaultOutcomes`, for this exit.",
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
            ? ctx.expression(key, value as string)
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
    if (resource.outcome !== undefined)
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
