/**
 * Shared verify rule for "input binding" top-level resources — the family
 * of `scalar` / `oneOf` / `manyOf` / `orderOf` / `matrix` / `experiment`
 * that all share the cross-cutting `prompt`, `instructions`, `input`,
 * `validation`, `autoSet`, `noAnswer` surface (plus the resource-tag
 * mixin's `when`).
 *
 * Each per-kind `verify` calls `verifyInputResourceCommon` first, then
 * runs the kind-specific checks (data-type recursion).
 */
import { FILTER_IMPLICIT_PARAMS } from "../shared/input-fields.ts";
import type { Resource, VerifyContext } from "../resources/registry.ts";

type InputResource = Extract<
  Resource,
  {
    kind:
      | "scalar"
      | "oneOf"
      | "manyOf"
      | "orderOf"
      | "matrix"
      | "cardSort"
      | "maxdiffPick"
      | "conjointPick"
      | "videoResponse"
      | "textHighlight";
  }
>;

export function verifyInputResourceCommon(
  resource: InputResource,
  ctx: VerifyContext,
): void {
  if (resource.when !== undefined) {
    ctx.checkExpressionScope(resource.when, `${ctx.path}.when`);
  }
  if (resource.autoSet !== undefined) {
    ctx.checkExpressionScope(resource.autoSet.when, `${ctx.path}.autoSet.when`);
    ctx.checkExpressionScope(
      resource.autoSet.value,
      `${ctx.path}.autoSet.value`,
    );
  }
  ctx.checkPipeReferences(resource.prompt, `${ctx.path}.prompt`);
  if (resource.instructions !== undefined) {
    ctx.checkPipeReferences(resource.instructions, `${ctx.path}.instructions`);
  }
  ctx.checkHtmlBalance(resource.prompt, `${ctx.path}.prompt`);
  if (resource.instructions !== undefined) {
    ctx.checkHtmlBalance(resource.instructions, `${ctx.path}.instructions`);
  }
  if (resource.input?.orderFrom !== undefined) {
    // `orderFrom` is a sort-key predicate over the rendered choice list,
    // with the same implicit single-arg `choice` param shape as
    // `ChoiceSource.filter`. Inject the same builtin set so the bare-body
    // form (`"choice.value"`, `"choice.label"`) verifies cleanly.
    ctx.checkExpressionScope(
      resource.input.orderFrom,
      `${ctx.path}.input.orderFrom`,
      FILTER_IMPLICIT_PARAMS,
    );
  }
  ctx.scope.declared.set(resource.name, resource.kind);
}
