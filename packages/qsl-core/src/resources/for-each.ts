/**
 * `forEach` — the ONE nested resource. Its `body: Resource[]` is a true
 * scope: items inside reference each other plus the `as` binding.
 *
 * Implicit loop counters `loopIndex` / `loop` are also in scope inside
 * the body.
 *
 * HCL surface: child resources are authored as native nested blocks —
 * `forEach "loop" { oneOf "Q1" {} scalar "Q2" {} }` — exactly the same
 * surface every resource uses at the top level. The parser prebuilds
 * the `Resource[]` and threads it through via `FOREACH_BODY_KEY`
 * (a private symbol on the body object); see
 * `parse-hcl/assemble.ts`.
 *
 * Iteration model — `over` is the ONE knob. `forEach` does NOT accept
 * `where` or `when`; use `over` instead (per-item filter via list
 * comprehension, whole-loop gate via `condition ? source : null`):
 *
 *   - Per-item filter: use a Terraform-style list comprehension with an
 *     `if` clause. The iter var is in scope across the body and filter.
 *
 *       over = [for r in Q2.rows : r if Q2.value[r.value] == 1]
 *
 *   - Whole-loop short-circuit: ternary in `over`. `null` / `undefined`
 *     evaluate to "skip the loop entirely" — equivalent to an empty
 *     array.
 *
 *       over = contains(Q14, 1) ? Q26.selected : null
 *
 *   - Combined: nest the comprehension inside the ternary.
 *
 *       over = contains(Q14, 1) ? [for c in Q26.selected : c if c.value != 9] : null
 *
 * `over` evaluation contract (every downstream runtime / adapter MUST
 * honor):
 *
 *     array          → iterate, one body invocation per element
 *     empty array    → zero iterations
 *     null           → treated as empty array (loop skipped, no warning)
 *     undefined      → treated as empty array (loop skipped, no warning)
 *     anything else  → authoring error; verifier flags statically when possible
 *
 * Schema cycle note: `body` references the recursive `Resource` union,
 * which is assembled in `./index.ts` from every kind's `schema` (including
 * this one). To break the cycle without forcing CommonJS-style `require`,
 * we register a resolver that `./index.ts` populates after building the
 * union; `z.lazy` reads from that resolver.
 */
import { z } from "zod";
import {
  ContestedAnnotationsSchema,
  type ContestedAnnotations,
} from "../shared/contested.ts";
import { expressionField, type Expression } from "../shared/expression.ts";
import { type Identifier, IdentifierSchema } from "../shared/identifier.ts";
import { DocSpanSchema, type DocSpan } from "../shared/doc-span.ts";
import type { Resource, ResourceKindSpec } from "./registry.ts";

/**
 * Symbol-keyed property the parser uses to hand off the prebuilt
 * `Resource[]` for this loop's body to `forEachKind.fromHcl`. Lives on
 * this resource file (rather than in the parser) so the parser →
 * resources direction stays unidirectional and no circular import is
 * introduced. Authors never see this key — symbols can't appear in HCL
 * source.
 */
export const FOREACH_BODY_KEY: unique symbol = Symbol("forEach.children");

/**
 * `forEach` carries the standard non-gating resource tag fields
 * (section / page / source / label) but NOT `when` — loop gating is
 * expressed via `over` evaluating to `null` / `[]`. See file docstring.
 */
export type ForEachResource = {
  kind: "forEach";
  name: Identifier;
  /**
   * Iterator source (full DSL expression). Evaluating to `null`,
   * `undefined`, or `[]` skips the loop entirely. Use a list
   * comprehension `[for x in src : x if pred]` for per-item predicates
   * and a ternary for whole-loop gating.
   */
  over: Expression;
  /** Name bound to the current item inside the body. */
  as: Identifier;
  /**
   * Per-iteration body. In HCL these are authored as native nested
   * blocks (`oneOf "Q1" {}`, `scalar "Q2" {}`, …) inside the loop —
   * identical syntax to the top-level resource surface.
   */
  body: Resource[];
  /** Display hint: `merge` = all iterations on one page, `segment` = one page each. */
  separator?: "merge" | "segment";
  contested?: ContestedAnnotations;
  // Subset of ResourceTags — `when` is intentionally omitted; gate the
  // loop through `over` instead.
  section?: string;
  page?: string;
  source?: DocSpan;
  label?: string;
};

let resolveResourceSchema: () => z.ZodType<Resource> = () => {
  throw new Error(
    "ResourceSchema is not yet registered. Import `./index.ts` (the resources barrel) before parsing a forEach body.",
  );
};

/**
 * Called by `./index.ts` after the resource union is constructed, so the
 * forEach schema can resolve `body` items recursively without a static
 * import cycle. Internal API; not part of the public package surface.
 */
export function registerForEachBodyResolver(
  fn: () => z.ZodType<Resource>,
): void {
  resolveResourceSchema = fn;
}

const lazyResource: z.ZodType<Resource> = z.lazy(() => resolveResourceSchema());

export const ForEachResourceSchema = z.object({
  kind: z.literal("forEach"),
  name: IdentifierSchema,
  over: expressionField({ type: "array", items: "any" }),
  as: IdentifierSchema,
  body: z.array(lazyResource),
  separator: z.enum(["merge", "segment"]).optional(),
  contested: ContestedAnnotationsSchema,
  // Inline the non-gating subset of RESOURCE_TAG_FIELDS — `when` is
  // intentionally omitted (see file docstring).
  section: z.string().optional(),
  page: z.string().optional(),
  source: DocSpanSchema.optional(),
  label: z.string().optional(),
}) as z.ZodType<ForEachResource>;

export const forEachKind: ResourceKindSpec<ForEachResource> = {
  kind: "forEach",
  schema: ForEachResourceSchema,
  description:
    "Iterating block. Binds `<as>` to each item in `over` and renders `body` per iteration.",
  authoring: "named",
  exposes: { presented: true, value: false, answered: false },
  fromHcl(label, body, ctx) {
    // Reject `body = [...]` array form — only native nested blocks are assembled.
    if (body["body"] !== undefined) {
      throw new Error(
        `forEach "${label ?? ""}": \`body = [{ kind = "...", ... }]\` is not supported. Author child resources as native nested blocks (e.g. \`oneOf "Q1" {}\`, \`scalar "Q2" {}\`) directly inside the \`forEach\` block.`,
      );
    }

    // `where` / `when` on forEach are not supported — both belong in `over`:
    // per-item filtering is a list comprehension
    // `over = [for x in src : x if pred]`, whole-loop gating is
    // `over = condition ? source : null`.
    if (body["where"] !== undefined) {
      throw new Error(
        `forEach "${label ?? ""}": \`where\` is no longer accepted. Inline the predicate into \`over\` via a list comprehension — e.g. \`over = [for x in <source> : x if <predicate>]\`. Per-item filtering and whole-loop gating are now both expressed through \`over\`.`,
      );
    }
    if (body["when"] !== undefined) {
      throw new Error(
        `forEach "${label ?? ""}": \`when\` is no longer accepted on \`forEach\`. Gate the loop by making \`over\` evaluate to \`null\` (or an empty array) — e.g. \`over = <when-condition> ? <original-over> : null\`. Empty / null \`over\` skips the loop entirely.`,
      );
    }

    const carrier = body as Record<string | symbol, unknown>;
    const childRaw = carrier[FOREACH_BODY_KEY];
    const bodyResources = Array.isArray(childRaw)
      ? (childRaw as Resource[])
      : [];
    // Read the non-gating tag subset directly — we don't call
    // `ctx.readResourceTags(body)` because it would surface `when` (we
    // rejected it above, so it's never present, but inlining the read
    // makes the omission explicit).
    const tags = ctx.readResourceTags(body) as {
      section?: string;
      page?: string;
      source?: DocSpan;
      label?: string;
      when?: Expression;
    };
    const { when: _droppedWhen, ...nonGatingTags } = tags;
    return {
      kind: "forEach",
      name: label!,
      over: ctx.requireRuntimeExpression(body["over"], "over"),
      as: ctx.stripInterp(body["as"]) as string,
      body: bodyResources,
      ...(body["separator"] !== undefined
        ? {
            separator: ctx.stripInterp(body["separator"]) as
              "merge" | "segment",
          }
        : {}),
      ...nonGatingTags,
      ...ctx.readContested(body),
    };
  },
  verify(resource, ctx) {
    ctx.checkExpressionScope(resource.over, `${ctx.path}.over`);

    // Body scope is LEXICALLY scoped: snapshot `declared` before the
    // body walk and restore it afterward. Inside the body, the `as`
    // binding is in scope along with implicit loop counters
    // (`loopIndex`, `loop`); body-resource names also go into
    // `declared` (mounted by their own `verify` methods) so siblings
    // inside the same body can reference each other bare. After the
    // body completes, every body-introduced declaration is torn down —
    // bare references to a body-local name from outside the loop are
    // an undeclared-identifier finding. To read a body resource from
    // outside the loop, use the namespaced form `<loopName>.<bodyName>`,
    // which is validated by `expression-checks.ts` against
    // `scope.loopBodies`.
    const beforeDeclared = new Map(ctx.scope.declared);
    const beforeIterators = ctx.scope.loopIterators;
    ctx.scope.loopIterators = new Set([
      ...(beforeIterators ?? []),
      resource.as,
    ]);
    ctx.scope.declared.set(resource.as, "forEach");
    ctx.scope.declared.set("loopIndex", "forEach");
    ctx.scope.declared.set("loop", "forEach");

    ctx.visitResources(resource.body, `${ctx.path}.body`);

    ctx.scope.loopIterators = beforeIterators;
    ctx.scope.declared.clear();
    for (const [name, kind] of beforeDeclared) {
      ctx.scope.declared.set(name, kind);
    }

    ctx.scope.declared.set(resource.name, "forEach");
  },
};
