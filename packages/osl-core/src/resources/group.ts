import { ANNOTATION_FIELDS, type Annotations } from "../shared/annotations.ts";
import {
  PageReferenceSchema,
  type PageReference,
} from "../shared/resource-reference.ts";
/**
 * `group` — presentation-order container for a fixed set of named sibling
 * resources. Unlike `forEach`, this is NOT iteration: the body runs once
 * and only the **display order** of children may change per respondent
 * when `randomize` is set.
 *
 * Child resource names leak into the enclosing scope (Q18 stays Q18) —
 * there is no binder and no `<group>.<child>` namespace.
 *
 * HCL surface mirrors `forEach`: child resources are authored as native
 * nested blocks. The parser prebuilds the `Resource[]` and threads it
 * through via `GROUP_BODY_KEY`.
 *
 * Schema cycle note: same `z.lazy` + resolver pattern as `forEach`.
 */
import { z } from "zod";
import { expressionField, type Expression } from "../shared/expression.ts";
import { type Identifier, IdentifierSchema } from "../shared/identifier.ts";
import {
  RandomizeSpecSchema,
  type RandomizeSpec,
} from "../shared/input-spec.ts";
import type { HclMapContext, Resource, ResourceKindSpec } from "./registry.ts";

/**
 * Symbol-keyed property the parser uses to hand off the prebuilt
 * `Resource[]` for this group's body to `groupKind.fromHcl`.
 */
export const GROUP_BODY_KEY: unique symbol = Symbol("group.children");

/** Body kinds allowed inside a presentation `group` (v1). */
export const GROUP_BODY_KINDS = new Set([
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

  page?: PageReference;
  annotations?: Annotations;
};

let resolveResourceSchema: () => z.ZodType<Resource> = () => {
  throw new Error(
    "ResourceSchema is not yet registered. Import `./index.ts` (the resources barrel) before parsing a group body.",
  );
};

export function registerGroupBodyResolver(fn: () => z.ZodType<Resource>): void {
  resolveResourceSchema = fn;
}

const lazyResource: z.ZodType<Resource> = z.lazy(() => resolveResourceSchema());

export const GroupResourceSchema = z.object({
  kind: z.literal("group"),
  name: IdentifierSchema,
  body: z.array(lazyResource),
  randomize: RandomizeSpecSchema.optional(),
  when: expressionField("boolean").optional(),
  page: PageReferenceSchema.optional(),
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

export const groupKind: ResourceKindSpec<GroupResource> = {
  kind: "group",
  schema: GroupResourceSchema,
  description:
    "Presentation group. Renders `body` once; optional `randomize` reorders child display without renaming them.",
  authoring: "named",
  exposes: { presented: true, value: false, answered: false },
  fromHcl(label, body, ctx) {
    const carrier = body as Record<string | symbol, unknown>;
    const childRaw = carrier[GROUP_BODY_KEY];
    const bodyResources = Array.isArray(childRaw)
      ? (childRaw as Resource[])
      : [];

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
          reason: `group "${resource.name}" does not allow body kind "${child.kind}" — use group / input / display / var resources`,
        });
      }
    }

    // Child names leak into the enclosing scope: visit without
    // snapshot/restore so sibling declarations remain visible outside.
    ctx.visitResources(resource.body, `${ctx.path}.body`);
    ctx.scope.declared.set(resource.name, "group");
  },
};
