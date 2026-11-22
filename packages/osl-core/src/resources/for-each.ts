import { ANNOTATION_FIELDS, type Annotations } from "../shared/annotations.ts";
/**
 * `forEach` — repeats its body once per item of `over`. The loop's name is
 * the handle: it is the list of passes, everywhere. A pass has `item`,
 * `index` and the body's elements by name.
 *
 * Inside the body, `<loop>.item` and `<loop>.index` mean the current pass,
 * and siblings are referenced bare. Another pass is reached by index
 * (`<loop>[<loop>.index - 1].item`). Outside the body, a loop is read by
 * index (`<loop>[0].rating.value`) or with a `for` over the list; body names
 * do not escape it. See `verifier/loop-index.ts` for the index rules.
 *
 * HCL surface: child resources are authored as native nested blocks, the
 * same surface every resource uses at the top level. The parser prebuilds
 * the `Resource[]` and threads it through via `NESTED_BODY_KEY`.
 *
 * `over` is the one knob. Shuffling and filtering are written in it:
 *
 *   - Shuffle: `over = shuffle(Q1.selected)`.
 *   - Per-item filter: `over = [for r in Q2.rows : r if Q2.value[r.value] == 1]`.
 *   - Whole-loop gate: `over = contains(Q14.value, 1) ? Q26.selected : null`.
 *
 * `over` evaluation contract (every downstream runtime / adapter MUST
 * honor):
 *
 *     array          → iterate, one pass per element
 *     empty array    → zero passes
 *     null           → treated as empty array (loop skipped, no warning)
 *     anything else  → authoring error; verifier flags statically when possible
 */
import { z } from "zod";
import { expressionField, type Expression } from "../shared/expression.ts";
import { type Identifier, IdentifierSchema } from "../shared/identifier.ts";
import { elementType } from "../expressions/value-types.ts";
import type { Resource, ResourceKindSpec } from "./registry.ts";
import { lazyResourceSchema, readNestedBody } from "./nested-body.ts";
import { defineResource } from "./definition.ts";

/** @public */
export type ForEachResource = {
  kind: "forEach";
  name: Identifier;
  /**
   * The list of items (full DSL expression). Evaluating to `null` or `[]`
   * skips the loop entirely.
   */
  over: Expression;
  /**
   * The body of each pass, authored as native nested blocks inside the
   * loop.
   */
  body: Resource[];
  annotations?: Annotations;
};

/** @public */
export const ForEachResourceSchema = z
  .object({
    kind: z.literal("forEach"),
    name: IdentifierSchema,
    over: expressionField({ type: "array", items: "any" }),
    body: z.array(lazyResourceSchema),
    ...ANNOTATION_FIELDS,
  })
  .strict() as z.ZodType<ForEachResource>;

export const forEachKind: ResourceKindSpec<ForEachResource> =
  defineResource<ForEachResource>({
    kind: "forEach",
    schema: ForEachResourceSchema,
    description:
      "Loop. Repeats its nested body once per item of `over`; its name is the list of passes, each with `item`, `index` and the body's elements.",
    authoring: "named",
    members: {
      item: {
        schema: z.unknown(),
        description:
          "The current pass's item from `over`. Only inside the loop's body; elsewhere read a pass by index, such as `brands[0].item`.",
        example: "brands.item.label",
        type: (resource, context) =>
          elementType(context.expression(resource.over)),
      },
      index: {
        schema: z.number().int(),
        description:
          "The current pass's position, from 0. Only inside the loop's body.",
        example: "brands.index > 0",
      },
    },
    fromHcl(label, body, ctx) {
      // A loop has no `when`: it is gated through `over`.
      return {
        kind: "forEach",
        name: label!,
        over: ctx.requireRuntimeExpression(body["over"], "over"),
        body: readNestedBody(body),
      };
    },
    verify(resource, ctx) {
      ctx.checkExpressionScope(resource.over, `${ctx.path}.over`);

      // The body is a lexical scope: its names are visible to its siblings
      // and torn down after it, so a body name read bare from outside the
      // loop is undeclared. Inside, the loop's own name reaches the
      // current pass (`<loop>.item`, `<loop>.index`).
      const beforeDeclared = new Map(ctx.scope.declared);
      const beforeLoops = ctx.scope.enclosingLoops;
      ctx.scope.enclosingLoops = new Set([
        ...(beforeLoops ?? []),
        resource.name,
      ]);
      ctx.scope.declared.set(resource.name, "forEach");

      ctx.visitResources(resource.body, `${ctx.path}.body`);

      ctx.scope.enclosingLoops = beforeLoops;
      ctx.scope.declared.clear();
      for (const [name, kind] of beforeDeclared) {
        ctx.scope.declared.set(name, kind);
      }

      ctx.scope.declared.set(resource.name, "forEach");
    },
  });
