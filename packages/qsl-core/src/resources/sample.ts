import {
  arrayType,
  unionType,
  valueTypeOf,
} from "../expressions/value-types.ts";
/**
 * `sample` — flat-pool selection. Owns a per-respondent assignment from a
 * declared item pool (e.g. monadic concept rotation, MaxDiff item sets).
 *
 * Selection happens in two axes:
 *   - `pickN` items per round.
 *   - `rounds` rounds total. `rounds = 1` produces a single-shot
 *     assignment (the cell-rotation form); `rounds > 1` produces N
 *     independent rounds (the MaxDiff-set form).
 *
 * Output shape: `T[][]` of length `rounds`, each inner array of length
 * `pickN`. Downstream consumers reference the assignment as
 * `<name>.assigned`. Single-round consumers usually wrap with
 * `flatten(<name>.assigned)` to collapse to a flat `T[]`.
 *
 * Authored as labeled blocks at the top level. Items accept either an
 * inline-array shorthand or repeated `item {}` blocks:
 *
 *   sample "productCells" {
 *     pickN  = 2
 *     rounds = 1
 *     when   = S0A == 1
 *     strategy = {
 *       algorithm = "leastFill"
 *       balanceOn = [hS2b, S3]
 *     }
 *     items = [
 *       { value = 1, label = "Powder Cleaner" },
 *       { value = 2, label = "Cream or Soft Cleanser" }
 *     ]
 *   }
 *
 *   sample "claimSets" {
 *     pickN  = 4
 *     rounds = 12
 *     strategy = { algorithm = "balanced" }
 *
 *     item {
 *       value = 1
 *       label = "Claim 1"
 *     }
 *     item {
 *       value = 2
 *       label = "Claim 2"
 *     }
 *   }
 *
 * Replaces the deprecated `balancedSample(items, n)` builtin: the sampling
 * strategy moves from a hidden helper-function call into a declared
 * resource the verifier and adapters can reason about.
 */
import { z } from "zod";
import { ChoiceValueSchema, type ChoiceValue } from "../shared/choice.ts";
import { ContentSchema, type Content } from "../shared/content.ts";
import { type Identifier, IdentifierSchema } from "../shared/identifier.ts";
import {
  RESOURCE_TAG_FIELDS,
  type ResourceTags,
} from "../shared/resource-tags.ts";
import {
  SELECTION_FIELDS,
  SampleStrategySchema,
  type SampleStrategy,
  type SelectionFields,
} from "../shared/selection-strategy.ts";
import type { HclMapContext, ResourceKindSpec } from "./registry.ts";

const SampleItemSchema = z.object({
  value: ChoiceValueSchema,
  label: ContentSchema.optional(),
  /** Optional grouping tag for grouped randomization within rounds. */
  group: IdentifierSchema.optional(),
  /** If true, this item keeps its document-order position when rounds randomize. */
  randomizeExempt: z.boolean().optional(),
  /**
   * Per-item weight for `strategy.algorithm = "weighted"`. Must be > 0.
   * Required when the resource's strategy is `weighted`; ignored otherwise.
   */
  weight: z.number().positive().optional(),
});

export type SampleItem = {
  value: ChoiceValue;
  label?: Content;
  group?: Identifier;
  randomizeExempt?: boolean;
  weight?: number;
};

export const SampleResourceSchema = z
  .object({
    kind: z.literal("sample"),
    name: IdentifierSchema,
    items: z.array(SampleItemSchema).min(1),
    strategy: SampleStrategySchema,
    ...SELECTION_FIELDS,
    ...RESOURCE_TAG_FIELDS,
  })
  .superRefine((resource, ctx) => {
    if (resource.pickN > resource.items.length) {
      ctx.addIssue({
        code: "custom",
        path: ["pickN"],
        message: `pickN (${resource.pickN}) cannot exceed items.length (${resource.items.length})`,
      });
    }
    if (resource.strategy.algorithm === "weighted") {
      const missing = resource.items.findIndex(
        (item) => item.weight === undefined,
      );
      if (missing !== -1) {
        ctx.addIssue({
          code: "custom",
          path: ["items", missing, "weight"],
          message:
            'strategy.algorithm = "weighted" requires `weight` on every item',
        });
      }
    }
  });

export type SampleResource = {
  kind: "sample";
  name: Identifier;
  items: SampleItem[];
  strategy: SampleStrategy;
} & SelectionFields &
  ResourceTags;

export const sampleKind: ResourceKindSpec<SampleResource> = {
  kind: "sample",
  schema: SampleResourceSchema as unknown as z.ZodType<SampleResource>,
  description:
    "Flat-pool selection. Per-respondent assignment of `pickN` items × `rounds` from a declared pool, governed by a strategy. Downstream consumers reference `<name>.assigned`.",
  authoring: "named",
  exposes: { presented: false, value: false, answered: false },
  outputs: { assigned: { available: true, array: true } },
  outputType(resource, member) {
    if (member === "assigned")
      return arrayType(
        arrayType(unionType(...resource.items.map(valueTypeOf))),
      );
  },
  fromHcl(label, body, ctx) {
    const name = label!;
    const pickN = ctx.toNumber(body["pickN"]);
    if (pickN === undefined) {
      throw new Error(`sample "${name}" must declare \`pickN = <int >= 1>\``);
    }
    const rounds = ctx.toNumber(body["rounds"]) ?? 1;
    const items = readSampleItems(name, body, ctx);
    const strategy = readSampleStrategy(name, body["strategy"], ctx);
    const tags = ctx.readResourceTags(body);
    return {
      kind: "sample",
      name,
      pickN,
      rounds,
      items,
      strategy,
      ...(tags.section !== undefined ? { section: tags.section } : {}),
      ...(tags.page !== undefined ? { page: tags.page } : {}),
      ...(tags.slot !== undefined ? { slot: tags.slot } : {}),
      ...(tags.when !== undefined ? { when: tags.when } : {}),
      ...(tags.label !== undefined ? { label: tags.label } : {}),
    };
  },
  verify(resource, ctx) {
    if (resource.when !== undefined) {
      ctx.checkExpressionScope(resource.when, `${ctx.path}.when`);
    }
    if (resource.strategy.algorithm === "leastFill") {
      resource.strategy.balanceOn.forEach((expr, i) => {
        ctx.checkExpressionScope(expr, `${ctx.path}.strategy.balanceOn[${i}]`);
      });
    }
    ctx.scope.declared.set(resource.name, "sample");
  },
};

function readSampleItems(
  name: string,
  body: Record<string, unknown>,
  ctx: HclMapContext,
): SampleItem[] {
  // Block form: `item { value = 1, label = "..." }` (one or many). hcl2json
  // collects repeated unlabeled blocks into a single key with an array
  // value.
  const blockItems = body["item"];
  if (Array.isArray(blockItems) && blockItems.length > 0) {
    return blockItems.map((raw, i) => mapSampleItem(name, raw, ctx, i));
  }

  // Inline-array form: `items = [ { value = 1, label = "..." }, ... ]`.
  const inlineItems = body["items"];
  if (Array.isArray(inlineItems) && inlineItems.length > 0) {
    return inlineItems.map((raw, i) => mapSampleItem(name, raw, ctx, i));
  }

  throw new Error(
    `sample "${name}" must declare items via inline \`items = [...]\` or repeated \`item {}\` blocks`,
  );
}

function mapSampleItem(
  name: string,
  raw: unknown,
  ctx: HclMapContext,
  index: number,
): SampleItem {
  if (!ctx.isObject(raw)) {
    throw new Error(`sample "${name}" item[${index}] must be an object`);
  }
  const value = ctx.stripInterp(raw["value"]) as
    string | number | boolean | undefined;
  if (value === undefined) {
    throw new Error(`sample "${name}" item[${index}].value is required`);
  }
  const label = ctx.readContent(raw["label"]);
  const group = ctx.stripInterp(raw["group"]) as string | undefined;
  const weight = ctx.toNumber(raw["weight"]);
  const randomizeExempt =
    typeof raw["randomizeExempt"] === "boolean"
      ? (raw["randomizeExempt"] as boolean)
      : undefined;
  return {
    value,
    ...(label !== undefined ? { label } : {}),
    ...(group !== undefined ? { group } : {}),
    ...(randomizeExempt !== undefined ? { randomizeExempt } : {}),
    ...(weight !== undefined ? { weight } : {}),
  };
}

function readSampleStrategy(
  name: string,
  raw: unknown,
  ctx: HclMapContext,
): SampleStrategy {
  if (!ctx.isObject(raw)) {
    throw new Error(
      `sample "${name}" must declare \`strategy = { algorithm = "...", ... }\``,
    );
  }
  if (raw["family"] !== undefined) {
    throw new Error(
      `sample "${name}" strategy no longer uses \`family\` / \`method\` — use \`algorithm = "balanced" | "sparse" | "rotational" | "leastFill" | "random" | "weighted"\``,
    );
  }
  const algorithm = ctx.stripInterp(raw["algorithm"]) as string | undefined;
  if (!algorithm) {
    throw new Error(`sample "${name}" strategy.algorithm is required`);
  }
  switch (algorithm) {
    case "balanced":
    case "sparse":
    case "rotational":
      return { algorithm };
    case "leastFill": {
      const rawBalanceOn = raw["balanceOn"];
      const balanceOn = Array.isArray(rawBalanceOn)
        ? rawBalanceOn.map((entry, i) =>
            ctx.requireRuntimeExpression(entry, `strategy.balanceOn[${i}]`),
          )
        : [];
      const quotaSheet =
        raw["quotaSheet"] === undefined
          ? undefined
          : ctx.stripInterp(raw["quotaSheet"]);
      if (
        quotaSheet !== undefined &&
        (typeof quotaSheet !== "string" || quotaSheet.length === 0)
      ) {
        throw new Error(
          `sample "${name}" strategy.quotaSheet must be a quota name`,
        );
      }
      return {
        algorithm: "leastFill",
        balanceOn,
        ...(quotaSheet ? { quotaSheet } : {}),
      };
    }
    case "random":
      return { algorithm: "random" };
    case "weighted":
      return { algorithm: "weighted" };
    default:
      throw new Error(
        `sample "${name}" strategy.algorithm = "${algorithm}" is unknown (expected "balanced" / "sparse" / "rotational" / "leastFill" / "random" / "weighted")`,
      );
  }
}
