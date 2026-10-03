/**
 * `quota` — sample-management quota group. Buckets respondents into named
 * cells via `when` predicates and an optional fill constraint (target /
 * max / min / *Percent). Quotas with NO bucket-level constraints are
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
 * buckets. `*Percent` constraints inside buckets anchor against the
 * study-wide `metadata.totalRespondents`; the verifier flags `*Percent`
 * use when that field is absent.
 */
import { z } from "zod";
import { expressionField, type Expression } from "../shared/expression.ts";
import { type Identifier, IdentifierSchema } from "../shared/identifier.ts";
import {
  RESOURCE_TAG_FIELDS,
  type ResourceTags,
} from "../shared/resource-tags.ts";
import type { ResourceKindSpec } from "./registry.ts";

const QuotaBucketSchema = z
  .object({
    name: IdentifierSchema,
    when: expressionField("boolean"),
    target: z.number().int().min(0).optional(),
    max: z.number().int().min(0).optional(),
    min: z.number().int().min(0).optional(),
    maxPercent: z.number().min(0).max(100).optional(),
    minPercent: z.number().min(0).max(100).optional(),
  })
  .superRefine((bucket, ctx) => {
    const hasTarget = bucket.target !== undefined;
    const hasRange =
      bucket.max !== undefined ||
      bucket.min !== undefined ||
      bucket.maxPercent !== undefined ||
      bucket.minPercent !== undefined;
    if (hasTarget && hasRange) {
      ctx.addIssue({
        code: "custom",
        path: ["target"],
        message:
          "`target` is mutually exclusive with `min` / `max` / `minPercent` / `maxPercent`",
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
    if (
      bucket.minPercent !== undefined &&
      bucket.maxPercent !== undefined &&
      bucket.minPercent > bucket.maxPercent
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["minPercent"],
        message: "`minPercent` must be less than or equal to `maxPercent`",
      });
    }
  });
export type QuotaBucket = {
  name: Identifier;
  when: Expression;
  target?: number;
  max?: number;
  min?: number;
  maxPercent?: number;
  minPercent?: number;
};

export const QuotaResourceSchema = z.object({
  kind: z.literal("quota"),
  name: IdentifierSchema,
  buckets: z.array(QuotaBucketSchema).min(1),
  ...RESOURCE_TAG_FIELDS,
});

export type QuotaResource = {
  kind: "quota";
  name: Identifier;
  buckets: QuotaBucket[];
} & ResourceTags;

export const quotaKind: ResourceKindSpec<QuotaResource> = {
  kind: "quota",
  schema: QuotaResourceSchema,
  description:
    "Sample-management quota group. Buckets respondents into named cells; constraints (target / max / min / *Percent) are optional — bare buckets are tally counters.",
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
    const tags = ctx.readResourceTags(body);
    return {
      kind: "quota",
      name: label!,
      buckets,
      ...(tags.section !== undefined ? { section: tags.section } : {}),
      ...(tags.page !== undefined ? { page: tags.page } : {}),
      ...(tags.when !== undefined ? { when: tags.when } : {}),
      ...(tags.label !== undefined ? { label: tags.label } : {}),
    };
  },
  verify(resource, ctx) {
    if (resource.when !== undefined) {
      ctx.checkExpressionScope(resource.when, `${ctx.path}.when`);
    }
    const hasTotalRespondents = ctx.scope.totalRespondents !== undefined;
    resource.buckets.forEach((bucket, i) => {
      const bp = `${ctx.path}.buckets[${i}]`;
      ctx.visit(bp);
      ctx.checkExpressionScope(bucket.when, `${bp}.when`);
      if (
        !hasTotalRespondents &&
        (bucket.maxPercent !== undefined || bucket.minPercent !== undefined)
      ) {
        ctx.emit({
          path: `${bp}.${bucket.maxPercent !== undefined ? "maxPercent" : "minPercent"}`,
          level: "low",
          reason:
            "`maxPercent` / `minPercent` anchor against `metadata.totalRespondents`, but the metadata block does not declare it — declare `metadata.totalRespondents = <N>` or convert the bucket to absolute `min` / `max` counts",
        });
      }
    });
    ctx.scope.declared.set(resource.name, "quota");
  },
};

function mapBucket(
  name: string,
  raw: Record<string, unknown>,
  ctx: import("./registry.ts").HclMapContext,
): QuotaBucket {
  const target = ctx.toNumber(raw["target"]);
  const max = ctx.toNumber(raw["max"]);
  const min = ctx.toNumber(raw["min"]);
  const maxPercent = ctx.toNumber(raw["maxPercent"]);
  const minPercent = ctx.toNumber(raw["minPercent"]);
  return {
    name,
    when: ctx.requireRuntimeExpression(raw["when"], `bucket "${name}".when`),
    ...(target !== undefined ? { target } : {}),
    ...(max !== undefined ? { max } : {}),
    ...(min !== undefined ? { min } : {}),
    ...(maxPercent !== undefined ? { maxPercent } : {}),
    ...(minPercent !== undefined ? { minPercent } : {}),
  };
}
