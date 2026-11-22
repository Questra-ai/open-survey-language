import { z } from "zod";
import { isValidSkipTargetKind } from "./skip-targets.ts";
import { type Identifier, IdentifierSchema } from "../shared/identifier.ts";
import {
  RESOURCE_TAG_FIELDS,
  type ResourceTags,
} from "../shared/resource-tags.ts";
import type { ResourceKindSpec } from "./registry.ts";

export const SkipResourceSchema = z.object({
  kind: z.literal("skip"),
  name: IdentifierSchema,
  target: IdentifierSchema,
  ...RESOURCE_TAG_FIELDS,
});
export type SkipResource = {
  kind: "skip";
  name: Identifier;
  target: Identifier;
} & ResourceTags;

export const skipKind: ResourceKindSpec<SkipResource> = {
  kind: "skip",
  schema: SkipResourceSchema,
  description:
    "Explicit jump to a named downstream question or display screen. Target must be an input or display resource — not terminate, skip, sample, or other logic.",
  authoring: "named",
  exposes: { presented: true, value: false, answered: false },
  fromHcl(label, body, ctx) {
    return {
      kind: "skip",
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
    // forward jump is the entire point of `skip` — we only emit a
    // finding when the target is declared NOWHERE in the program. This
    // is a real broken reference: a host cannot navigate to a target
    // that does not exist. Common authoring error: confusing a section/page TAG
    // with a resource name (e.g. `target = "openEndedAndList"` when the
    // intent was to jump to the first resource in the
    // `openEndedAndList` section). Forward jumps to a target that
    // appears later in document order are legitimate and silent.
    const targetKind = ctx.scope.declared.get(resource.target);
    if (targetKind !== undefined && !isValidSkipTargetKind(targetKind)) {
      ctx.emit({
        path: `${ctx.path}.target`,
        level: "medium",
        reason: `skip target "${resource.target}" is a ${targetKind} resource — \`skip.target\` must name a downstream question or instruction screen (text, number, date, time, textList, numberList, radio, checkbox, rank, matrix, maxdiff, conjoint, recording, textHighlight, or display). Use choice \`terminate\` or a \`terminate { when }\` block for screen-outs; do not route through \`skip\` to terminate, skip, sample, var, quota, or other logic.`,
      });
    } else if (!ctx.scope.allNames.has(resource.target)) {
      ctx.emit({
        path: `${ctx.path}.target`,
        level: "medium",
        reason: `skip target "${resource.target}" is not declared anywhere in the program — \`target\` must be a top-level resource NAME (e.g. the question code "Q_WHY_VISIT"), not a page declaration. Re-point this skip at a destination question or display resource.`,
      });
    }
    ctx.scope.declared.set(resource.name, "skip");
  },
};
