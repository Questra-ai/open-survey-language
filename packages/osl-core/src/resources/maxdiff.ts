import { elementType, unanswered } from "../expressions/value-types.ts";
/**
 * `maxdiff` — MaxDiff-style most/least selection ask for ONE screen.
 *
 * A `maxdiff` block represents a SINGLE screen — the respondent picks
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
 *     maxdiff "Q1" {
 *       prompt     = "Which message is most/least motivating?"
 *       items      = claim      # the per-iteration set
 *       leftLabel  = "Most Motivating"
 *       rightLabel = "Least Motivating"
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
import type { ResourceKindSpec } from "./registry.ts";

/** A best-worst screen is always answered by the respondent. */
const { optional: _optional, ...MAXDIFF_INPUT_FIELDS } = INPUT_FIELDS;

export const MaxdiffResourceSchema = z.object({
  kind: z.literal("maxdiff"),
  name: IdentifierSchema,
  /**
   * Expression that evaluates to a `T[]` of items shown on a single
   * screen — typically the per-iteration `as` binding of an enclosing
   * `forEach` over `<sampleName>.assigned`.
   */
  items: expressionField({ type: "array", items: "any" }),
  leftLabel: ContentSchema,
  rightLabel: ContentSchema,
  ...MAXDIFF_INPUT_FIELDS,
  ...RESOURCE_TAG_FIELDS,
});

export type MaxdiffResource = {
  kind: "maxdiff";
  name: Identifier;
  items: Expression;
  leftLabel: Content;
  rightLabel: Content;
} & Omit<InputFields, "optional"> &
  ResourceTags;

export const maxdiffKind: ResourceKindSpec<MaxdiffResource> & {
  inputBinding: true;
} = {
  kind: "maxdiff",
  schema: MaxdiffResourceSchema as unknown as z.ZodType<MaxdiffResource>,
  description:
    "MaxDiff most/least input ask. Reads sets from an upstream `sample` resource and collects per-set best/worst picks.",
  authoring: "named",
  exposes: { presented: true, value: false, answered: true },
  inputBinding: true,
  outputs: {
    most: { available: true, array: false },
    least: { available: true, array: false },
  },
  outputType(resource, member, ctx) {
    const item = unanswered(elementType(ctx.expression(resource.items)));
    if (member === "most" || member === "least") return item;
  },
  fromHcl(label, body, ctx) {
    const name = label!;
    const items = ctx.requireRuntimeExpression(body["items"], "items");
    const leftLabel = ctx.readContent(body["leftLabel"]);
    const rightLabel = ctx.readContent(body["rightLabel"]);
    if (leftLabel === undefined) {
      throw new Error(`maxdiff "${name}" must declare \`leftLabel\``);
    }
    if (rightLabel === undefined) {
      throw new Error(`maxdiff "${name}" must declare \`rightLabel\``);
    }
    const { optional: _authoredOptional, ...fields } = readInputFields(
      "maxdiff",
      name,
      body,
      ctx,
    );
    return {
      kind: "maxdiff",
      name,
      ...fields,
      items,
      leftLabel,
      rightLabel,
      ...ctx.readResourceTags(body),
    };
  },
  verify(resource, ctx) {
    verifyInputResourceCommon(resource, ctx);
    ctx.checkExpressionScope(resource.items, `${ctx.path}.items`);
    ctx.checkPipeReferences(resource.leftLabel, `${ctx.path}.leftLabel`);
    ctx.checkPipeReferences(resource.rightLabel, `${ctx.path}.rightLabel`);
    ctx.checkContentMarkup(resource.leftLabel, `${ctx.path}.leftLabel`);
    ctx.checkContentMarkup(resource.rightLabel, `${ctx.path}.rightLabel`);
  },
};
