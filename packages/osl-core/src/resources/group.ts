import { ANNOTATION_FIELDS, type Annotations } from "../shared/annotations.ts";
/**
 * `group` — ordering and conditioning container for a fixed set of named
 * sibling resources. It never decides screens: its children are each a page
 * of their own unless the group sits inside a page. Unlike `forEach`, this is NOT iteration: the body runs once
 * and only the **display order** of children may change per respondent
 * when `randomize` is set.
 *
 * Child resource names leak into the enclosing scope (Q18 stays Q18) —
 * there is no binder and no `<group>.<child>` namespace.
 *
 * HCL surface mirrors `page` and `forEach`: child resources are authored as
 * native nested blocks. The parser prebuilds the `Resource[]` and threads it
 * through via `NESTED_BODY_KEY`.
 */
import { z } from "zod";
import { expressionField, type Expression } from "../shared/expression.ts";
import { type Identifier, IdentifierSchema } from "../shared/identifier.ts";
import {
  RandomizeSpecSchema,
  type RandomizeSpec,
} from "../shared/input-spec.ts";
import type { HclMapContext, Resource, ResourceKindSpec } from "./registry.ts";
import { lazyResourceSchema, readNestedBody } from "./nested-body.ts";
import { defineResource } from "./definition.ts";

/** Body kinds allowed inside a `group`. */
export const GROUP_BODY_KINDS = new Set([
  "page",
  "group",
  "text",
  "number",
  "date",
  "time",
  "textList",
  "numberList",
  "radio",
  "checkbox",
  "rank",
  "radioGrid",
  "checkboxGrid",
  "numberGrid",
  "textGrid",
  "maxdiff",
  "conjoint",
  "recording",
  "textHighlight",
  "custom",
  "display",
  "var",
]);

export type GroupResource = {
  kind: "group";
  name: Identifier;
  /** Child resources in declared (document) order. */
  body: Resource[];
  /**
   * Presentation-order strategy for unlocked children.
   * Omit / false → keep declared order.
   */
  randomize?: RandomizeSpec;
  when?: Expression;
  annotations?: Annotations;
};

export const GroupResourceSchema = z.object({
  kind: z.literal("group"),
  name: IdentifierSchema,
  body: z.array(lazyResourceSchema),
  randomize: RandomizeSpecSchema.optional(),
  when: expressionField("boolean").optional(),
  ...ANNOTATION_FIELDS,
}) as z.ZodType<GroupResource>;

function readRandomizeSpec(
  raw: unknown,
  ctx: HclMapContext,
): RandomizeSpec | undefined {
  if (raw === undefined) return undefined;
  const parsed = RandomizeSpecSchema.safeParse(ctx.mapValue(raw));
  if (!parsed.success) {
    throw new Error(
      `group randomize must be a boolean, strategy string (shuffle/flip/…), or structured { strategy, items, groups } object`,
    );
  }
  return parsed.data;
}

export const groupKind: ResourceKindSpec<GroupResource> =
  defineResource<GroupResource>({
    kind: "group",
    schema: GroupResourceSchema,
    description:
      "Group. Orders and conditions its nested children; optional `randomize` shuffles them without renaming them, and `when` skips them all.",
    authoring: "named",
    members: {
      presented: {
        schema: z.boolean(),
        description:
          "True when execution reached the group and its `when` held, so its children could be shown.",
        example: "brandBlock.presented",
      },
    },
    fromHcl(label, body, ctx) {
      const bodyResources = readNestedBody(body);
      const common = ctx.readElementFields(body);
      const randomize = readRandomizeSpec(body["randomize"], ctx);

      return {
        kind: "group",
        name: label!,
        body: bodyResources,
        ...(randomize !== undefined ? { randomize } : {}),
        ...common,
      };
    },
    verify(resource, ctx) {
      if (resource.when !== undefined) {
        ctx.checkExpressionScope(resource.when, `${ctx.path}.when`);
      }

      for (let i = 0; i < resource.body.length; i++) {
        const child = resource.body[i]!;
        if (!GROUP_BODY_KINDS.has(child.kind)) {
          ctx.emit({
            path: `${ctx.path}.body[${i}]`,
            level: "low",
            reason: `group "${resource.name}" does not allow body kind "${child.kind}" — use page / group / input / display / var resources`,
          });
        }
      }

      // Child names leak into the enclosing scope: visit without
      // snapshot/restore so sibling declarations remain visible outside.
      ctx.visitResources(resource.body, `${ctx.path}.body`);
      ctx.scope.declared.set(resource.name, "group");
    },
  });
