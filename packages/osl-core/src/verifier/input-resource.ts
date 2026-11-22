import { verifyInputDefault } from "./input-default.ts";
/** Common input declaration; dynamic-field validation is schema-driven. */
import type { VerifyContext } from "../resources/registry.ts";
import type { InitializableInput } from "./input-default.ts";

export function verifyInputResourceCommon(
  resource: InitializableInput,
  ctx: VerifyContext,
): void {
  verifyInputDefault(resource, ctx);
  // Constraints address the proposed answer through this resource's name.
  // The shared dynamic visitor runs after the resource's domain checks.
  ctx.scope.declared.set(resource.name, resource.kind);
  for (const [i] of (resource.validation ?? []).entries())
    ctx.visit(`${ctx.path}.validation[${i}]`);
}
