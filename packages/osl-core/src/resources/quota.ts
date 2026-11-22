/**
 * `quota` — sample-management quota group. Buckets respondents into named
 * cells via `when` predicates and an optional fill constraint (target /
 * max / min). Quotas with NO bucket-level constraints are
 * tally / monitoring groups: counted but never rejected.
 *
 * Authored as labeled blocks at the top level:
 *
 *     quota "productCell" {
 *       bucket "powder" {
 *         when   = contains(Q0A, 1)
 *         target = 320
 *       }
 *     }
 *
 * The optional resource-level `when` is a group qualifier — only
 * respondents satisfying it are eligible for any of this quota's
 * buckets.
 */
import { z } from "zod";
import { expressionField, type Expression } from "../shared/expression.ts";
import { type Identifier, IdentifierSchema } from "../shared/identifier.ts";
import {
  ELEMENT_FIELDS,
  type ElementFields,
} from "../shared/element-fields.ts";
import type { ResourceKindSpec } from "./registry.ts";

const QuotaBucketSchema = z
  .object({
    name: IdentifierSchema,
    when: expressionField("boolean"),
    target: z.number().int().min(0).optional(),
    max: z.number().int().min(0).optional(),
    min: z.number().int().min(0).optional(),
  })
  .superRefine((bucket, ctx) => {
    const hasTarget = bucket.target !== undefined;
    const hasRange = bucket.max !== undefined || bucket.min !== undefined;
    if (hasTarget && hasRange) {
      ctx.addIssue({
        code: "custom",
        path: ["target"],
        message: "`target` is mutually exclusive with `min` / `max`",
      });
    }
    if (
      bucket.min !== undefined &&
      bucket.max !== undefined &&
      bucket.min > bucket.max
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["min"],
        message: "`min` must be less than or equal to `max`",
      });
    }
  });
export type QuotaBucket = {
  name: Identifier;
  when: Expression;
  target?: number;
  max?: number;
  min?: number;
};

export const QuotaResourceSchema = z.object({
  kind: z.literal("quota"),
  name: IdentifierSchema,
  buckets: z.array(QuotaBucketSchema).min(1),
  ...ELEMENT_FIELDS,
});

export type QuotaResource = {
  kind: "quota";
  name: Identifier;
  buckets: QuotaBucket[];
} & ElementFields;

export const quotaKind: ResourceKindSpec<QuotaResource> = {
  kind: "quota",
  schema: QuotaResourceSchema,
  description:
    "Sample-management quota group. Buckets respondents into named cells; constraints (target / max / min) are optional — bare buckets are tally counters.",
  authoring: "named",
  exposes: { presented: false, value: false, answered: false },
  hclAttributes: { omit: ["buckets"] },
  fromHcl(label, body, ctx) {
    const bucketsRaw = body["bucket"];
    if (!ctx.isObject(bucketsRaw)) {
      throw new Error(
        `quota "${label}" must declare at least one \`bucket "..." { ... }\` block`,
      );
    }
    const buckets: QuotaBucket[] = [];
    for (const [bucketName, candidates] of Object.entries(bucketsRaw)) {
      if (!Array.isArray(candidates)) continue;
      for (const candidate of candidates) {
        if (!ctx.isObject(candidate)) continue;
        buckets.push(mapBucket(bucketName, candidate, ctx));
      }
    }
    if (buckets.length === 0) {
      throw new Error(
        `quota "${label}" must declare at least one \`bucket "..." { ... }\` block`,
      );
    }
    const common = ctx.readElementFields(body);
    return {
      kind: "quota",
      name: label!,
      buckets,
      ...(common.page !== undefined ? { page: common.page } : {}),
      ...(common.when !== undefined ? { when: common.when } : {}),
    };
  },
  verify(resource, ctx) {
    if (resource.when !== undefined) {
      ctx.checkExpressionScope(resource.when, `${ctx.path}.when`);
    }
    resource.buckets.forEach((bucket, i) => {
      const bp = `${ctx.path}.buckets[${i}]`;
      ctx.visit(bp);
      ctx.checkExpressionScope(bucket.when, `${bp}.when`);
    });
    ctx.scope.declared.set(resource.name, "quota");
  },
};

const BUCKET_ATTRIBUTES = new Set(["when", "target", "max", "min"]);

function mapBucket(
  name: string,
  raw: Record<string, unknown>,
  ctx: import("./registry.ts").HclMapContext,
): QuotaBucket {
  for (const key of Object.keys(raw))
    if (!BUCKET_ATTRIBUTES.has(key))
      throw new Error(`Unknown attribute "${key}" on quota bucket "${name}".`);
  const target = ctx.toNumber(raw["target"]);
  const max = ctx.toNumber(raw["max"]);
  const min = ctx.toNumber(raw["min"]);
  return {
    name,
    when: ctx.requireRuntimeExpression(raw["when"], `bucket "${name}".when`),
    ...(target !== undefined ? { target } : {}),
    ...(max !== undefined ? { max } : {}),
    ...(min !== undefined ? { min } : {}),
  };
}
