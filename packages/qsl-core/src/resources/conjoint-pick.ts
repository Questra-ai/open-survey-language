import { elementType, unanswered } from "../expressions/value-types.ts";
/**
 * `conjointPick` — Choice-Based Conjoint (CBC) input ask for ONE task.
 *
 * Replaces the conjoint arm of the deprecated `experiment` resource. A
 * `conjointPick` block represents a SINGLE task — the respondent
 * compares the supplied `profiles` and picks one (or "none", if
 * enabled). To collect picks across the full multi-task design, wrap
 * the ask in a `forEach` over the upstream `cross`'s `assigned` field;
 * the loop iterates one profile-set per task and the ask runs once per
 * iteration.
 *
 *   cross "vacationDesign" {
 *     conceptsPerTask = 3
 *     tasksPerVersion = 12
 *     versions        = 100
 *     strategy        = { algorithm = "balancedOverlap" }
 *     attribute "destination" { level { value = "aruba", label = "Aruba" } ... }
 *     attribute "price"       { level { value = 999,    label = "$999" } ... }
 *   }
 *
 *   forEach "tasksLoop" {
 *     over = vacationDesign.assigned
 *     as   = "task"          # T[] — one task's pickN profiles
 *
 *     conjointPick "Q5" {
 *       prompt            = "Which package would you choose?"
 *       profiles          = task
 *       includeNoneOption = true
 *       noneLabel         = "None of these"
 *       display           = "card"
 *
 *       # Optional Sawtooth-style follow-up per task:
 *       dualChoice = { question = "Would you actually buy this?" }
 *     }
 *   }
 *
 * Per-iteration binding:
 *   - `<name>.value` — the chosen profile (or `null` if "none" was picked).
 *
 * To read across all iterations from outside the loop, address the ask
 * through its enclosing loop:
 *
 *   [for it in tasksLoop.Q5 : it.value]    # (Profile | null)[] of length `rounds`
 *
 * Bare references to `Q5` from outside the loop are an undeclared-
 * identifier error.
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

const ConjointDualChoiceSchema = z.object({
  question: ContentSchema,
});
export type ConjointDualChoice = { question: Content };

export const ConjointPickResourceSchema = z.object({
  kind: z.literal("conjointPick"),
  name: IdentifierSchema,
  /**
   * Expression evaluating to a `Profile[]` of profiles shown on a
   * single task — typically the per-iteration `as` binding of an
   * enclosing `forEach` over `<crossName>.assigned`.
   */
  profiles: expressionField({
    type: "array",
    items: { type: "object", fields: {}, open: true },
  }),
  includeNoneOption: z.boolean().optional(),
  noneLabel: ContentSchema.optional(),
  /** Visual layout. `"card"` = one panel per profile; `"table"` = side-by-side rows. */
  display: z.enum(["card", "table"]).optional(),
  dualChoice: ConjointDualChoiceSchema.optional(),
  ...INPUT_FIELDS,
  ...RESOURCE_TAG_FIELDS,
});

export type ConjointPickResource = {
  kind: "conjointPick";
  name: Identifier;
  profiles: Expression;
  includeNoneOption?: boolean;
  noneLabel?: Content;
  display?: "card" | "table";
  dualChoice?: ConjointDualChoice;
} & InputFields &
  ResourceTags;

export const conjointPickKind: ResourceKindSpec<ConjointPickResource> & {
  inputBinding: true;
} = {
  kind: "conjointPick",
  schema:
    ConjointPickResourceSchema as unknown as z.ZodType<ConjointPickResource>,
  description:
    "CBC input ask. Reads tasks from an upstream `cross` resource and collects one chosen profile per task.",
  authoring: "named",
  exposes: { presented: true, value: true, answered: true },
  inputBinding: true,
  outputType(resource, member, ctx) {
    if (member === "value")
      return unanswered(elementType(ctx.expression(resource.profiles)));
  },
  fromHcl(label, body, ctx) {
    const name = label!;
    const profiles = ctx.requireRuntimeExpression(body["profiles"], "profiles");
    const includeNoneOption =
      typeof body["includeNoneOption"] === "boolean"
        ? (body["includeNoneOption"] as boolean)
        : undefined;
    const noneLabel = ctx.readContent(body["noneLabel"]);
    const displayRaw = ctx.stripInterp(body["display"]) as string | undefined;
    if (
      displayRaw !== undefined &&
      displayRaw !== "card" &&
      displayRaw !== "table"
    ) {
      throw new Error(
        `conjointPick "${name}" display = "${displayRaw}" is invalid (use "card" or "table")`,
      );
    }
    const dualChoice = readDualChoice(name, body["dualChoice"], ctx);
    return {
      kind: "conjointPick",
      name,
      ...readInputFields("conjointPick", name, body, ctx),
      profiles,
      ...(includeNoneOption !== undefined ? { includeNoneOption } : {}),
      ...(noneLabel !== undefined ? { noneLabel } : {}),
      ...(displayRaw !== undefined
        ? { display: displayRaw as "card" | "table" }
        : {}),
      ...(dualChoice !== undefined ? { dualChoice } : {}),
      ...ctx.readResourceTags(body),
      ...ctx.readContested(body),
    };
  },
  verify(resource, ctx) {
    verifyInputResourceCommon(resource, ctx);
    ctx.checkExpressionScope(resource.profiles, `${ctx.path}.profiles`);
    if (resource.noneLabel !== undefined) {
      ctx.checkPipeReferences(resource.noneLabel, `${ctx.path}.noneLabel`);
      ctx.checkHtmlBalance(resource.noneLabel, `${ctx.path}.noneLabel`);
    }
    if (resource.dualChoice !== undefined) {
      ctx.checkPipeReferences(
        resource.dualChoice.question,
        `${ctx.path}.dualChoice.question`,
      );
      ctx.checkHtmlBalance(
        resource.dualChoice.question,
        `${ctx.path}.dualChoice.question`,
      );
    }
  },
};

function readDualChoice(
  name: string,
  raw: unknown,
  ctx: HclMapContext,
): ConjointDualChoice | undefined {
  if (raw === undefined) return undefined;
  if (!ctx.isObject(raw)) {
    throw new Error(
      `conjointPick "${name}" dualChoice must be an object \`{ question = "..." }\``,
    );
  }
  const question = ctx.readContent(raw["question"]);
  if (question === undefined) {
    throw new Error(`conjointPick "${name}" dualChoice.question is required`);
  }
  return { question };
}
