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

export const TerminateResourceSchema = z.object({
  kind: z.literal("terminate"),
  name: IdentifierSchema,
  /**
   * Researcher-defined reason code referencing a `terminationReason`
   * resource on the program.
   */
  code: IdentifierSchema,
  message: ContentSchema.optional(),
  contested: ContestedAnnotationsSchema,
  ...RESOURCE_TAG_FIELDS,
});
export type TerminateResource = {
  kind: "terminate";
  name: Identifier;
  code: Identifier;
  message?: Content;
  contested?: ContestedAnnotations;
} & ResourceTags;

export const terminateKind: ResourceKindSpec<TerminateResource> = {
  kind: "terminate",
  schema: TerminateResourceSchema,
  description:
    "End-survey directive. References a `terminationReason` by `code`; optional `message` shows respondent-facing copy.",
  authoring: "named",
  exposes: { presented: true, value: false, answered: false },
  fromHcl(label, body, ctx) {
    const codeRaw = ctx.stripInterp(body["code"]) as string | undefined;
    return {
      kind: "terminate",
      name: label!,
      code: codeRaw ?? "screenOut",
      ...(body["message"] !== undefined
        ? { message: ctx.readContent(body["message"]) ?? "" }
        : {}),
      ...ctx.readResourceTags(body),
      ...ctx.readContested(body),
    };
  },
  verify(resource, ctx) {
    // Validate `code` against the program's `terminationReason` registry.
    // Skipped when the program declares no codes (which is fine for
    // smaller fixtures that haven't yet declared a registry).
    if (
      ctx.scope.terminationCodes.size > 0 &&
      !ctx.scope.terminationCodes.has(resource.code)
    ) {
      ctx.emit({
        path: `${ctx.path}.code`,
        level: "low",
        reason: `terminate code "${resource.code}" does not resolve to a terminationReason resource`,
      });
    }
    if (resource.when !== undefined) {
      ctx.checkExpressionScope(resource.when, `${ctx.path}.when`);
    }
    if (resource.message !== undefined) {
      ctx.checkHtmlBalance(resource.message, `${ctx.path}.message`);
    }
    ctx.scope.declared.set(resource.name, "terminate");
  },
};
