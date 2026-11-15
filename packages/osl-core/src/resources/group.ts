import {
  TRANSLATION_FIELDS,
  type Translations,
} from "../shared/translations.ts";
import {
  ANNOTATION_FIELDS,
  AnnotationTagsSchema,
  type Annotations,
} from "../shared/annotations.ts";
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
  "scalar",
  "oneOf",
  "manyOf",
  "orderOf",
  "matrix",
  "cardSort",
  "maxdiffPick",
  "conjointPick",
  "videoResponse",
  "textHighlight",
  "present",
  "compute",
  "image",
  "video",
  "audio",
  "file",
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
  /** `merge` = same page; `segment` = page break between children. */
  separator?: "merge" | "segment";
  when?: Expression;

  page?: PageReference;
  tags?: string[];
  annotations?: Annotations;
  translations?: Translations;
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
  separator: z.enum(["merge", "segment"]).optional(),
  when: expressionField("boolean").optional(),
  page: PageReferenceSchema.optional(),
  tags: AnnotationTagsSchema.optional(),
  ...ANNOTATION_FIELDS,
  ...TRANSLATION_FIELDS,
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
    if (body["body"] !== undefined) {
      throw new Error(
        `group "${label ?? ""}": \`body = [{ kind = "...", ... }]\` is not supported. Author child resources as native nested blocks (e.g. \`manyOf "Q18" {}\`) directly inside the \`group\` block.`,
      );
    }

    const carrier = body as Record<string | symbol, unknown>;
    const childRaw = carrier[GROUP_BODY_KEY];
    const bodyResources = Array.isArray(childRaw)
      ? (childRaw as Resource[])
      : [];

    const tags = ctx.readResourceTags(body);
    const randomize = readRandomizeSpec(body["randomize"], ctx);

    return {
      kind: "group",
      name: label!,
      body: bodyResources,
      ...(randomize !== undefined ? { randomize } : {}),
      ...(body["separator"] !== undefined
        ? {
            separator: ctx.stripInterp(body["separator"]) as
              "merge" | "segment",
          }
        : {}),
      ...tags,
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
          reason: `group "${resource.name}" does not allow body kind "${child.kind}" — use group / input / present / compute / asset resources`,
        });
      }
    }

    // Child names leak into the enclosing scope: visit without
    // snapshot/restore so sibling declarations remain visible outside.
    ctx.visitResources(resource.body, `${ctx.path}.body`);
    ctx.scope.declared.set(resource.name, "group");
  },
};
