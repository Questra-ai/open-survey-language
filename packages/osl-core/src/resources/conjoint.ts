/**
 * `conjoint` — one screen of a choice-based conjoint: the respondent sees
 * several product profiles and chooses one, or none when `noneLabel` offers
 * that.
 *
 *   forEach "phoneTask" {
 *     over = phoneSets.tasks
 *     as   = "task"
 *
 *     conjoint "preferred" {
 *       prompt     = "Which of these phones would you choose?"
 *       profiles   = task
 *       attributes = [
 *         { name = "brand", label = "Brand", levels = [{ value = "acme", label = "Acme" }, { value = "bolt", label = "Bolt" }] },
 *         { name = "price", label = "Price", levels = [{ value = 399, label = "$399" }, { value = 499, label = "$499" }] }
 *       ]
 *       noneLabel = "I would not choose any of these"
 *     }
 *   }
 *
 * `profiles` holds the rows of the current task; `attributes` is the
 * vocabulary the design's columns refer to. The order of the profiles comes
 * from the design. A conjoint screen is always answered: it takes no
 * `optional`, `default`, `disabled` or `autoSet`. Showing the profiles as
 * cards or as a table is presentation, the annotation `"osl/widget"`.
 */
import { z } from "zod";
import { ContentSchema } from "../shared/content.ts";
import { expressionField } from "../shared/expression.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import { HclAttributeError } from "../shared/name-reference.ts";
import {
  unanswered,
  unionType,
  valueTypeOf,
  type ValueType,
} from "../expressions/value-types.ts";
import { defineResource } from "./definition.ts";
import {
  LabelledValueSchema,
  NullableLabelledValueSchema,
  readResearchQuestionFields,
  researchQuestionFields,
  researchQuestionStatus,
  verifyResearchQuestion,
} from "./research-question.ts";
import type { HclMapContext } from "./registry.ts";

const uniqueBy =
  <T>(owner: string, key: (entry: T) => string, field: string) =>
  (entries: T[], ctx: z.RefinementCtx) => {
    const seen = new Set<string>();
    entries.forEach((entry, i) => {
      const k = key(entry);
      if (seen.has(k))
        ctx.addIssue({
          code: "custom",
          path: [i, field],
          message: `${owner} must be unique`,
        });
      seen.add(k);
    });
  };

/** One attribute of the products: its column name in the design, its label and its levels. */
export const ConjointAttributeSchema = z
  .object({
    /** The design's column for this attribute. */
    name: IdentifierSchema,
    label: ContentSchema,
    levels: z
      .array(LabelledValueSchema)
      .min(1)
      .superRefine(
        uniqueBy(
          "conjoint level values",
          (level) => `${typeof level.value}:${JSON.stringify(level.value)}`,
          "value",
        ),
      ),
  })
  .strict();

/** @public */
export const ConjointResourceSchema = z.object({
  kind: z.literal("conjoint"),
  name: IdentifierSchema,
  ...researchQuestionFields("conjoint", ["required"]),
  /** The rows of the current task, usually the iterator of a loop over an `assign`'s tasks. */
  profiles: expressionField({
    type: "array",
    items: { type: "object", fields: {}, open: true },
  }),
  /** The attributes the design's columns refer to, each with its levels. */
  attributes: z
    .array(ConjointAttributeSchema)
    .min(1)
    .superRefine(
      uniqueBy(
        "conjoint attribute names",
        (attribute: z.infer<typeof ConjointAttributeSchema>) => attribute.name,
        "name",
      ),
    ),
  /** Offers a none option, with this wording. */
  noneLabel: ContentSchema.optional(),
});

/** @public */
export type ConjointResource = z.infer<typeof ConjointResourceSchema>;

function selectedType(resource: ConjointResource): ValueType {
  return {
    type: "object",
    fields: Object.fromEntries(
      resource.attributes.map((attribute) => [
        attribute.name,
        {
          type: "object",
          fields: {
            value: unionType(
              ...attribute.levels.map((level) => valueTypeOf(level.value)),
            ),
            label: "string",
          },
        } satisfies ValueType,
      ]),
    ),
  };
}

export const conjointKind = defineResource<ConjointResource>({
  kind: "conjoint",
  schema: ConjointResourceSchema,
  description:
    "One choice-based conjoint screen. The respondent chooses one of the current task's `profiles`, described by `attributes` and their levels, or none when `noneLabel` is given. Always answered.",
  authoring: "named",
  inputBinding: true,
  members: {
    value: {
      schema: z.number().int().nullable(),
      description:
        "The number the design gives the chosen profile; null when the none option was chosen or the screen was not answered.",
      example: "preferred.value",
    },
    selected: {
      schema: z
        .record(z.string(), NullableLabelledValueSchema.unwrap())
        .nullable(),
      description:
        "The chosen profile as a record of attribute name to its level, each `{ value, label }`; null when none was chosen or the screen was not answered.",
      example: "preferred.selected.brand.label",
      type: (resource) => unanswered(selectedType(resource)),
    },
    none: {
      schema: z.boolean(),
      description: "The respondent chose the none option.",
      example: "preferred.none",
      availability: {
        when: (resource) => resource.noneLabel !== undefined,
        otherwise:
          "a conjoint has `.none` only where it offers a none option with `noneLabel`",
      },
    },
    ...researchQuestionStatus("preferred"),
  },
  fromHcl(label, body, ctx) {
    const name = label!;
    const owner = `conjoint "${name}"`;
    for (const field of ["profiles", "attributes"])
      if (body[field] === undefined)
        throw new Error(`${owner} must declare \`${field}\``);
    const noneLabel = ctx.readContent(body.noneLabel);
    return {
      kind: "conjoint",
      name,
      ...readResearchQuestionFields("conjoint", name, body, ctx),
      profiles: ctx.requireRuntimeExpression(body.profiles, "profiles"),
      attributes: readAttributes(body.attributes, owner, ctx),
      ...(noneLabel !== undefined ? { noneLabel } : {}),
    } as ConjointResource;
  },
  verify(resource, ctx) {
    verifyResearchQuestion(resource, ctx);
  },
});

const ATTRIBUTE_FIELDS = new Set(["name", "label", "levels"]);
const LEVEL_FIELDS = new Set(["value", "label"]);

function readAttributes(
  raw: unknown,
  owner: string,
  ctx: HclMapContext,
): unknown {
  if (!Array.isArray(raw))
    throw new HclAttributeError(
      "attributes",
      `${owner} attributes must be a list such as \`[{ name = "brand", label = "Brand", levels = [{ value = "acme", label = "Acme" }] }]\``,
    );
  return raw.map((attribute) => {
    if (!ctx.isObject(attribute)) return ctx.mapValue(attribute);
    for (const key of Object.keys(attribute))
      if (!ATTRIBUTE_FIELDS.has(key))
        throw new HclAttributeError(
          "attributes",
          `Unknown attribute "${key}" on a conjoint attribute; an attribute has name, label and levels.`,
        );
    const levels = attribute.levels;
    return {
      name: ctx.stripInterp(attribute.name),
      label: ctx.readContent(attribute.label),
      levels: Array.isArray(levels)
        ? levels.map((level) => {
            if (!ctx.isObject(level)) return ctx.mapValue(level);
            for (const key of Object.keys(level))
              if (!LEVEL_FIELDS.has(key))
                throw new HclAttributeError(
                  "attributes",
                  `Unknown attribute "${key}" on a conjoint level; a level has value and label.`,
                );
            return {
              value: ctx.stripInterp(level.value),
              label: ctx.readContent(level.label),
            };
          })
        : ctx.mapValue(levels),
    };
  });
}
