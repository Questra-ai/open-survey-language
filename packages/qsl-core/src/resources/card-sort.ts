import {
  arrayType,
  memberType,
  unanswered,
} from "../expressions/value-types.ts";
import { choiceSourceType } from "../shared/answer-types.ts";
/**
 * `cardSort` — card-to-category assignment input.
 *
 * A card sort is not a generic matrix in author intent: respondents assign
 * each card to one or more category buckets. Platform adapters may render it
 * as a native card-sort widget when available, or degrade to a matrix-like
 * shape when the target platform has no first-class equivalent.
 *
 * Value shape:
 *   assignOne  -> { [cardValue]: categoryValue | null }
 *   assignMany -> { [cardValue]: categoryValue[] }
 */
import { z } from "zod";
import {
  ChoiceSourceSchema,
  type ChoiceSource,
} from "../shared/choice-source.ts";
import { ContentSchema, type Content } from "../shared/content.ts";
import { IdentifierSchema, type Identifier } from "../shared/identifier.ts";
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

export const CardSortAnswerSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("assignOne"),
  }),
  z.object({
    kind: z.literal("assignMany"),
    min: z.number().int().min(0).optional(),
    max: z.number().int().min(1).optional(),
  }),
]);

export type CardSortAnswer =
  { kind: "assignOne" } | { kind: "assignMany"; min?: number; max?: number };

/** Per-category capacity — how many cards each bucket may hold. */
export const CardSortPerCategorySchema = z.object({
  min: z.number().int().min(0).optional(),
  max: z.number().int().min(1).optional(),
});

export type CardSortPerCategory = z.infer<typeof CardSortPerCategorySchema>;

export const CardSortResourceSchema = z.object({
  kind: z.literal("cardSort"),
  name: IdentifierSchema,
  cards: ChoiceSourceSchema,
  categories: ChoiceSourceSchema,
  answer: CardSortAnswerSchema,
  perCategory: CardSortPerCategorySchema.optional(),
  unassignedLabel: ContentSchema.optional(),
  cardColumns: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  ...INPUT_FIELDS,
  ...RESOURCE_TAG_FIELDS,
});

export type CardSortResource = {
  kind: "cardSort";
  name: Identifier;
  cards: ChoiceSource;
  categories: ChoiceSource;
  answer: CardSortAnswer;
  /** Caps how many cards each category bucket may hold (orthogonal to per-card assignMany min/max). */
  perCategory?: CardSortPerCategory;
  unassignedLabel?: Content;
  cardColumns?: 1 | 2 | 3;
} & InputFields &
  ResourceTags;

export const cardSortKind: ResourceKindSpec<CardSortResource> & {
  inputBinding: true;
} = {
  kind: "cardSort",
  schema: CardSortResourceSchema,
  description:
    "Card-to-category assignment input. Cards are assigned to one category (`assignOne`) or multiple categories (`assignMany`).",
  authoring: "named",
  exposes: { presented: true, value: true, answered: true },
  inputBinding: true,
  outputs: {
    cards: { available: true, array: true },
    categories: { available: true, array: true },
  },
  outputType(resource, member, ctx) {
    if (member === "cards" || member === "categories")
      return arrayType(choiceSourceType(resource[member], ctx));
    if (member === "value") {
      const category = memberType(
        choiceSourceType(resource.categories, ctx),
        "value",
      );
      return unanswered({
        type: "record",
        values:
          resource.answer.kind === "assignMany"
            ? arrayType(category)
            : unanswered(category),
      });
    }
  },
  fromHcl(label, body, ctx) {
    const name = label!;
    if (body["cards"] === undefined || body["categories"] === undefined) {
      throw new Error(
        `cardSort "${name}" must declare \`cards\` and \`categories\``,
      );
    }
    const answerRaw = body["answer"];
    if (!ctx.isObject(answerRaw)) {
      throw new Error(
        `cardSort "${name}" must declare an \`answer = { kind = "assignOne" | "assignMany", ... }\` block`,
      );
    }
    const answer = readCardSortAnswer(name, answerRaw, ctx);
    const cardColumns = ctx.toNumber(body["cardColumns"]);
    const perCategory = readCardSortPerCategory(name, body["perCategory"], ctx);
    return {
      kind: "cardSort",
      name,
      ...readInputFields("cardSort", name, body, ctx),
      cards: ctx.mapChoiceSource(body["cards"]),
      categories: ctx.mapChoiceSource(body["categories"]),
      answer,
      ...(perCategory !== undefined ? { perCategory } : {}),
      ...(body["unassignedLabel"] !== undefined
        ? { unassignedLabel: ctx.readContent(body["unassignedLabel"]) ?? "" }
        : {}),
      ...(cardColumns !== undefined
        ? { cardColumns: cardColumns as 1 | 2 | 3 }
        : {}),
      ...ctx.readResourceTags(body),
      ...ctx.readContested(body),
    };
  },
  verify(resource, ctx) {
    verifyInputResourceCommon(resource, ctx);
    ctx.visitDataType(
      {
        kind: "matrix",
        rows: resource.cards,
        cols: resource.categories,
        answer:
          resource.answer.kind === "assignMany"
            ? {
                kind: "pickMany",
                ...(resource.answer.min !== undefined
                  ? { min: resource.answer.min }
                  : {}),
                ...(resource.answer.max !== undefined
                  ? { max: resource.answer.max }
                  : {}),
              }
            : { kind: "pickOne" },
      },
      ctx.path,
      resource.name,
    );
    checkCardSortAnswer(resource, ctx);
    checkCardSortPerCategory(resource, ctx);
    checkStaticCardSortSize(resource, ctx);
    if (resource.unassignedLabel !== undefined) {
      ctx.checkPipeReferences(
        resource.unassignedLabel,
        `${ctx.path}.unassignedLabel`,
      );
      ctx.checkHtmlBalance(
        resource.unassignedLabel,
        `${ctx.path}.unassignedLabel`,
      );
    }
  },
};

function readCardSortPerCategory(
  name: string,
  raw: unknown,
  ctx: HclMapContext,
): CardSortPerCategory | undefined {
  if (raw === undefined) return undefined;
  if (!ctx.isObject(raw)) {
    throw new Error(
      `cardSort "${name}" perCategory must be an object with optional min / max`,
    );
  }
  const min = ctx.toNumber(raw["min"]);
  const max = ctx.toNumber(raw["max"]);
  if (min === undefined && max === undefined) return undefined;
  return {
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
  };
}

function readCardSortAnswer(
  name: string,
  raw: Record<string, unknown>,
  ctx: HclMapContext,
): CardSortAnswer {
  const kind = ctx.stripInterp(raw["kind"]) as string;
  if (kind === "assignOne") return { kind };
  if (kind === "assignMany") {
    const min = ctx.toNumber(raw["min"]);
    const max = ctx.toNumber(raw["max"]);
    return {
      kind,
      ...(min !== undefined ? { min } : {}),
      ...(max !== undefined ? { max } : {}),
    };
  }
  throw new Error(
    `cardSort "${name}" answer.kind = "${kind}" is unknown (expected "assignOne" or "assignMany")`,
  );
}

function checkCardSortAnswer(
  resource: CardSortResource,
  ctx: Parameters<NonNullable<typeof cardSortKind.verify>>[1],
): void {
  if (resource.answer.kind !== "assignMany") return;
  const { min, max } = resource.answer;
  if (min !== undefined && max !== undefined && min > max) {
    ctx.emit({
      path: `${ctx.path}.answer`,
      level: "medium",
      reason: `cardSort "${resource.name}" answer.min (${min}) is greater than answer.max (${max})`,
    });
  }
}

function checkCardSortPerCategory(
  resource: CardSortResource,
  ctx: Parameters<NonNullable<typeof cardSortKind.verify>>[1],
): void {
  const cap = resource.perCategory;
  if (!cap) return;
  const { min, max } = cap;
  if (min !== undefined && max !== undefined && min > max) {
    ctx.emit({
      path: `${ctx.path}.perCategory`,
      level: "medium",
      reason: `cardSort "${resource.name}" perCategory.min (${min}) is greater than perCategory.max (${max})`,
    });
  }
  if (
    resource.cards.kind === "static" &&
    max !== undefined &&
    resource.cards.choices.length > 0 &&
    max > resource.cards.choices.length
  ) {
    ctx.emit({
      path: `${ctx.path}.perCategory.max`,
      level: "low",
      reason: `cardSort "${resource.name}" perCategory.max (${max}) exceeds static card count (${resource.cards.choices.length})`,
    });
  }
}

function checkStaticCardSortSize(
  resource: CardSortResource,
  ctx: Parameters<NonNullable<typeof cardSortKind.verify>>[1],
): void {
  if (resource.cards.kind === "static" && resource.cards.choices.length < 2) {
    ctx.emit({
      path: `${ctx.path}.cards`,
      level: "low",
      reason:
        "cardSort has fewer than 2 static cards; Decipher Card Sort requires at least two rows and most card-sort UIs are not meaningful with one card",
    });
  }
  if (
    resource.categories.kind === "static" &&
    resource.categories.choices.length < 2
  ) {
    ctx.emit({
      path: `${ctx.path}.categories`,
      level: "low",
      reason:
        "cardSort has fewer than 2 static categories; Decipher Card Sort requires at least two columns",
    });
  }
}
