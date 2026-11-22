/** Automatic dynamic-leaf visitation, shared by all resource definitions. */
import {
  RESOURCE_KINDS,
  type Resource,
  type VerifyContext,
} from "../resources/index.ts";
import { resourceTypeEnvironment } from "../expressions/type-environment.ts";
import { literalResultIssues } from "../shared/expression-result.ts";
import type { ValueType } from "../expressions/value-types.ts";
import { extractContentTemplateSlots } from "../shared/content.ts";
import { inferExpressionType } from "../expressions/value-types.ts";
import {
  visitDynamicFields,
  resolveDynamicField,
} from "../shared/dynamic-fields.ts";

export function verifyDynamicResource(
  resource: Resource,
  ctx: VerifyContext,
): void {
  const spec = RESOURCE_KINDS.find((kind) => kind.kind === resource.kind);
  if (!spec) return;
  // Body resources are visited by their composition rule with their own scope.
  const boundaries = new Set(RESOURCE_KINDS.map((kind) => kind.schema));
  visitDynamicFields(
    spec.schema,
    resource,
    (site, value) => {
      const path = site.path ? `${ctx.path}.${site.path}` : ctx.path;
      const contract = site.contract;
      if (contract.kind === "specialized") {
        if (contract.hook !== "resource.verify" || !spec.verify)
          throw new Error(
            `Missing specialized dynamic hook: ${spec.kind}/${contract.hook}`,
          );
        return; // The orchestrator already invoked this explicitly declared hook.
      }
      if (contract.kind === "reference") return; // Checked by the shared relationship graph.
      if (contract.kind === "text") return; // Plain display text has no dynamic checks.
      if (typeof value !== "string") return;
      ctx.visit(path);
      if (contract.kind === "content" || contract.kind === "highlight") {
        ctx.checkPipeReferences(value, path);
        ctx.checkContentMarkup(value, path);
        for (const slot of extractContentTemplateSlots(value))
          ctx.checkExpressionType(slot, path, "any");
      } else {
        const env =
          ctx.scope.resourceScopes && ctx.scope.resourceScope
            ? resourceTypeEnvironment(
                ctx.scope.resourceScopes,
                ctx.scope.resourceScope,
              )
            : undefined;
        const typeContext = {
          root: resource,
          parent: site.parent,
          path: site.path,
          resource: (name: string) =>
            ctx.scope.resourceScopes?.resources.get(name),
          expression: (source: string) =>
            env ? inferExpressionType(source, env) : ("any" as ValueType),
          output: (member: string) =>
            env ? env.resolve(resource.name, member) : ("any" as ValueType),
        };
        const resolved = resolveDynamicField(site, typeContext)!;
        ctx.checkExpressionScope(
          value,
          path,
          resolved.locals ? new Set(resolved.locals.keys()) : undefined,
        );
        ctx.checkExpressionType(
          value,
          path,
          resolved.expected,
          resolved.locals,
          resolved.implicitParameterType,
        );
        if (resolved.resultSchema)
          for (const issue of literalResultIssues(
            value,
            resolved.resultSchema,
          ) ?? [])
            ctx.emit({
              path,
              level: "low",
              reason: `literal expression result violates schema: ${issue}`,
            });
      }
    },
    boundaries,
  );
}
