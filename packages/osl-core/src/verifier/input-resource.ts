import { autoSetCountConflict } from "./auto-set-count.ts";
import { verifyInputDefault } from "./input-default.ts";
/** Common input declaration; dynamic-field validation is schema-driven. */
import type { VerifyContext } from "../resources/registry.ts";
import type { InitializableInput } from "./input-default.ts";

export function verifyInputResourceCommon(
  resource: InitializableInput,
  ctx: VerifyContext,
): void {
  verifyInputDefault(resource, ctx);
  if (resource.when && resource.autoSet) {
    const reason = autoSetCountConflict(resource.when, resource.autoSet.when);
    if (reason)
      ctx.emit({
        path: `${ctx.path}.autoSet.when`,
        level: "medium",
        code: "unreachable-auto-set",
        reason,
      });
  }
  // Constraints address the proposed answer through this resource's name.
  // The shared dynamic visitor runs after the resource's domain checks.
  ctx.scope.declared.set(resource.name, resource.kind);
  for (const [i] of (resource.validation ?? []).entries())
    ctx.visit(`${ctx.path}.validation[${i}]`);
  for (const [i] of (resource.confirmation ?? []).entries())
    ctx.visit(`${ctx.path}.confirmation[${i}]`);
}
