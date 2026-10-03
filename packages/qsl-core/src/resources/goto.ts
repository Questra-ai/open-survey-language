import { z } from "zod";
import { isValidGotoTargetKind } from "./goto-targets.ts";
import { type Identifier, IdentifierSchema } from "../shared/identifier.ts";
import {
  RESOURCE_TAG_FIELDS,
  type ResourceTags,
} from "../shared/resource-tags.ts";
import type { ResourceKindSpec } from "./registry.ts";

export const GotoResourceSchema = z.object({
  kind: z.literal("goto"),
  name: IdentifierSchema,
  target: IdentifierSchema,
  ...RESOURCE_TAG_FIELDS,
});
export type GotoResource = {
  kind: "goto";
  name: Identifier;
  target: Identifier;
} & ResourceTags;

export const gotoKind: ResourceKindSpec<GotoResource> = {
  kind: "goto",
  schema: GotoResourceSchema,
  description:
    "Explicit jump to a named downstream question or present screen. Target must be an input or present resource — not terminate, goto, sample, or other logic.",
  authoring: "named",
  exposes: { presented: true, value: false, answered: false },
  fromHcl(label, body, ctx) {
    return {
      kind: "goto",
      name: label!,
      target: ctx.stripInterp(body["target"]) as string,
      ...ctx.readResourceTags(body),
    };
  },
  verify(resource, ctx) {
    if (resource.when !== undefined) {
      ctx.checkExpressionScope(resource.when, `${ctx.path}.when`);
    }
    // `target` is an Identifier referencing some downstream name. A
    // forward jump is the entire point of `goto` — we only emit a
    // finding when the target is declared NOWHERE in the program. This
    // is a real broken reference: downstream platform adapters (Decipher
    // in particular) reject the upload because the target question does
    // not exist. Common authoring error: confusing a section/page TAG
    // with a resource name (e.g. `target = "openEndedAndList"` when the
    // intent was to jump to the first resource in the
    // `openEndedAndList` section). Forward jumps to a target that
    // appears later in document order are legitimate and silent.
    const targetKind = ctx.scope.declared.get(resource.target);
    if (targetKind !== undefined && !isValidGotoTargetKind(targetKind)) {
      ctx.emit({
        path: `${ctx.path}.target`,
        level: "medium",
        reason: `goto target "${resource.target}" is a ${targetKind} resource — \`goto.target\` must name a downstream question or instruction screen (scalar, oneOf, manyOf, orderOf, matrix, cardSort, maxdiffPick, conjointPick, or present). Use choice \`terminate\` or a \`terminate { when }\` block for screen-outs; do not route through \`goto\` to terminate, goto, sample, compute, quota, or other logic.`,
      });
    } else if (!ctx.scope.allNames.has(resource.target)) {
      ctx.emit({
        path: `${ctx.path}.target`,
        level: "medium",
        reason: `goto target "${resource.target}" is not declared anywhere in the program — \`target\` must be a top-level resource NAME (e.g. the question code "Q_WHY_VISIT"), not a section/page tag. Re-point this goto at the first resource in the destination section.`,
      });
    }
    ctx.scope.declared.set(resource.name, "goto");
  },
};
