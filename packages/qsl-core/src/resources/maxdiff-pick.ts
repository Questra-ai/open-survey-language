import { elementType, unanswered } from "../expressions/value-types.ts";
/**
 * `maxdiffPick` — MaxDiff-style most/least selection ask for ONE screen.
 *
 * Replaces the MaxDiff arm of the deprecated `experiment` resource. A
 * `maxdiffPick` block represents a SINGLE screen — the respondent picks
 * one most + one least from the supplied `items`. To collect picks
 * across the full multi-round design, wrap the ask in a `forEach` over
 * the upstream `sample`'s `assigned` field; the loop iterates one set
 * per screen and the ask runs once per iteration.
 *
 *   sample "claimSets" {
 *     pickN  = 4
 *     rounds = 12
 *     strategy = { algorithm = "balanced" }
 *     items = [...]
 *   }
 *
 *   forEach "claimsLoop" {
 *     over = claimSets.assigned
 *     as   = "claim"            # T[] — one set of pickN items
 *
 *     maxdiffPick "Q1" {
 *       prompt     = "Which message is most/least motivating?"
 *       items      = claim      # the per-iteration set
 *       leftLabel  = "Most Motivating"
 *       rightLabel = "Least Motivating"
 *
 *       # Optional anchored MaxDiff (replaces the legacy
 *       # `conjoint.method = "maxdiffPrice"` shape):
 *       anchor = {
 *         kind  = "scale"
 *         min   = 1
 *         max   = 7
 *         label = "How likely to purchase?"
 *       }
 *     }
 *   }
 *
 * Per-iteration binding accessors:
 *   - `<name>.most`  — the item value picked as "most" on this screen.
 *   - `<name>.least` — the item value picked as "least" on this screen.
 *
 * To read across all iterations from outside the loop, address the ask
 * through its enclosing loop:
 *
 *   [for it in claimsLoop.Q1 : it.most]    # T[] of length `rounds`
 *   [for it in claimsLoop.Q1 : it.least]   # T[] of length `rounds`
 *
 * Bare references to `Q1` from outside the loop are an undeclared-
 * identifier error — loop-body resource names are visible only inside
 * the body and via the `<loopName>.<resourceName>` form.
 */
import { z } from "zod";
import { ContentSchema, type Content } from "../shared/content.ts";
import { expressionField, type Expression } from "../shared/expression.ts";
import { type Identifier, IdentifierSchema } from "../shared/identifier.ts";
import {
  INPUT_FIELDS,
  readInputFields,
  type InputFields,
} from "../shared/input-fields.ts";
import {
  RESOURCE_TAG_FIELDS,
  type ResourceTags,
} from "../shared/resource-tags.ts";
import { verifyInputResourceCommon } from "../verifier/input-resource.ts";
import type { HclMapContext, ResourceKindSpec } from "./registry.ts";

const MaxdiffAnchorSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("scale"),
    min: z.number().int(),
    max: z.number().int(),
    label: ContentSchema.optional(),
  }),
  z.object({
    kind: z.literal("monetary"),
    currency: z.string().min(1).default("USD"),
    label: ContentSchema.optional(),
  }),
]);
export type MaxdiffAnchor =
  | { kind: "scale"; min: number; max: number; label?: Content }
  | { kind: "monetary"; currency: string; label?: Content };

export const MaxdiffPickResourceSchema = z.object({
  kind: z.literal("maxdiffPick"),
  name: IdentifierSchema,
  /**
   * Expression that evaluates to a `T[]` of items shown on a single
   * screen — typically the per-iteration `as` binding of an enclosing
   * `forEach` over `<sampleName>.assigned`.
   */
  items: expressionField({ type: "array", items: "any" }),
  leftLabel: ContentSchema,
  rightLabel: ContentSchema,
  anchor: MaxdiffAnchorSchema.optional(),
  ...INPUT_FIELDS,
  ...RESOURCE_TAG_FIELDS,
});

export type MaxdiffPickResource = {
  kind: "maxdiffPick";
  name: Identifier;
  items: Expression;
  leftLabel: Content;
  rightLabel: Content;
  anchor?: MaxdiffAnchor;
} & InputFields &
  ResourceTags;

export const maxdiffPickKind: ResourceKindSpec<MaxdiffPickResource> & {
  inputBinding: true;
} = {
  kind: "maxdiffPick",
  schema:
    MaxdiffPickResourceSchema as unknown as z.ZodType<MaxdiffPickResource>,
  description:
    "MaxDiff most/least input ask. Reads sets from an upstream `sample` resource and collects per-set best/worst picks.",
  authoring: "named",
  exposes: { presented: true, value: true, answered: true },
  inputBinding: true,
  outputs: {
    most: { available: true, array: false },
    least: { available: true, array: false },
  },
  outputType(resource, member, ctx) {
    const item = unanswered(elementType(ctx.expression(resource.items)));
    if (member === "most" || member === "least") return item;
    if (member === "value")
      return unanswered({
        type: "object",
        fields: { most: item, least: item },
        open: true,
      });
  },
  fromHcl(label, body, ctx) {
    const name = label!;
    const items = ctx.requireRuntimeExpression(body["items"], "items");
    const leftLabel = ctx.readContent(body["leftLabel"]);
    const rightLabel = ctx.readContent(body["rightLabel"]);
    if (leftLabel === undefined) {
      throw new Error(`maxdiffPick "${name}" must declare \`leftLabel\``);
    }
    if (rightLabel === undefined) {
      throw new Error(`maxdiffPick "${name}" must declare \`rightLabel\``);
    }
    const anchor = readMaxdiffAnchor(name, body["anchor"], ctx);
    return {
      kind: "maxdiffPick",
      name,
      ...readInputFields("maxdiffPick", name, body, ctx),
      items,
      leftLabel,
      rightLabel,
      ...(anchor !== undefined ? { anchor } : {}),
      ...ctx.readResourceTags(body),
      ...ctx.readContested(body),
    };
  },
  verify(resource, ctx) {
    verifyInputResourceCommon(resource, ctx);
    ctx.checkExpressionScope(resource.items, `${ctx.path}.items`);
    ctx.checkPipeReferences(resource.leftLabel, `${ctx.path}.leftLabel`);
    ctx.checkPipeReferences(resource.rightLabel, `${ctx.path}.rightLabel`);
    ctx.checkHtmlBalance(resource.leftLabel, `${ctx.path}.leftLabel`);
    ctx.checkHtmlBalance(resource.rightLabel, `${ctx.path}.rightLabel`);
  },
};

function readMaxdiffAnchor(
  name: string,
  raw: unknown,
  ctx: HclMapContext,
): MaxdiffAnchor | undefined {
  if (raw === undefined) return undefined;
  if (!ctx.isObject(raw)) {
    throw new Error(
      `maxdiffPick "${name}" anchor must be an object \`{ kind = "scale" | "monetary", ... }\``,
    );
  }
  const kind = ctx.stripInterp(raw["kind"]) as string;
  const label = ctx.readContent(raw["label"]);
  if (kind === "scale") {
    const min = ctx.toNumber(raw["min"]);
    const max = ctx.toNumber(raw["max"]);
    if (min === undefined || max === undefined) {
      throw new Error(
        `maxdiffPick "${name}" anchor.kind = "scale" requires numeric \`min\` and \`max\``,
      );
    }
    return {
      kind: "scale",
      min,
      max,
      ...(label !== undefined ? { label } : {}),
    };
  }
  if (kind === "monetary") {
    const currency = (ctx.stripInterp(raw["currency"]) as string) ?? "USD";
    return {
      kind: "monetary",
      currency,
      ...(label !== undefined ? { label } : {}),
    };
  }
  throw new Error(
    `maxdiffPick "${name}" anchor.kind = "${kind}" is unknown (expected "scale" or "monetary")`,
  );
}
