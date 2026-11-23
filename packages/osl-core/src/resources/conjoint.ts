/**
 * `conjoint` — one screen of a choice-based conjoint: the respondent sees
 * several product profiles and chooses one, or none when `noneLabel` offers
 * that.
 *
 *   forEach "phoneTask" {
 *     over = phoneSets.tasks
 *
 *     conjoint "preferred" {
 *       prompt     = "Which of these phones would you choose?"
 *       profiles   = phoneTask.item
 *       attributes = [
 *         { name = "brand", label = "Brand", levels = [{ value = "acme", label = "Acme" }, { value = "bolt", label = "Bolt" }] },
 *         { name = "price", label = "Price", levels = [{ value = 399, label = "$399" }, { value = 499, label = "$499" }] }
 *       ]
 *       noneLabel = "I would not choose any of these"
 *     }
 *   }
 *
 * `profiles` holds the rows of the current task; `attributes` is the
 * vocabulary the design's columns refer to. Like `maxdiff` `items`,
 * `attributes`, and each attribute's `levels`, is an ordinary list: written
 * out, or an expression such as a reference to a shared list
 * (`levels = brands.choices`). The order of the profiles comes
 * from the design. A conjoint screen is always answered: it takes no
 * `optional`, `default`, `disabled` or `autoSet`. Showing the profiles as
 * cards or as a table is presentation, the annotation `"osl/widget"`.
 */
import { z } from "zod";
import { ContentSchema } from "../shared/content.ts";
import { expressionField } from "../shared/expression.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import { HclAttributeError } from "../shared/name-reference.ts";
import type { OutputContext } from "../expressions/resource-types.ts";
import {
  elementType,
  memberType,
  unanswered,
  type ValueType,
} from "../expressions/value-types.ts";
import { defineResource } from "./definition.ts";
import {
  labelledListSchema,
  labelledValueType,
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

/**
 * One attribute of the products: its column name in the design, its label
 * and its levels, `{ value, label }` entries written out or produced by an
 * expression.
 */
export const ConjointAttributeSchema = z
  .object({
    /** The design's column for this attribute. */
    name: IdentifierSchema,
    label: ContentSchema,
    levels: labelledListSchema("conjoint levels"),
  })
  .strict();

type ConjointAttribute = z.infer<typeof ConjointAttributeSchema>;

/**
 * The attributes as written, or an expression that produces them. An
 * expression yields the attributes as values: each level list is a plain
 * list of `{ value, label }`.
 */
const ConjointAttributesSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("static"),
    choices: z
      .array(ConjointAttributeSchema)
      .min(1)
      .superRefine(
        uniqueBy(
          "conjoint attribute names",
          (attribute: ConjointAttribute) => attribute.name,
          "name",
        ),
      ),
  }),
  z.object({
    kind: z.literal("expression"),
    expression: expressionField(
      z.array(
        z.object({
          name: z.string(),
          label: z.string(),
          levels: z.array(LabelledValueSchema),
        }),
      ),
    ),
  }),
]);

/** @public */
export const ConjointResourceSchema = z.object({
  kind: z.literal("conjoint"),
  name: IdentifierSchema,
  ...researchQuestionFields("conjoint", ["required"]),
  /** The rows of the current task, usually the iterator of a loop over the tasks of a version a `pick` gave. */
  profiles: expressionField({
    type: "array",
    items: { type: "object", fields: {}, open: true },
  }),
  /** The attributes the design's columns refer to, each with its levels. */
  attributes: ConjointAttributesSchema,
  /** Offers a none option, with this wording. */
  noneLabel: ContentSchema.optional(),
});

/** @public */
export type ConjointResource = z.infer<typeof ConjointResourceSchema>;

/**
 * A record of attribute name to its level. Written attributes give the
 * names; attributes produced by an expression give a record whose levels
 * are typed by what the expression's entries hold.
 */
function selectedType(
  resource: ConjointResource,
  ctx: OutputContext,
): ValueType {
  const { attributes } = resource;
  if (attributes.kind === "expression") {
    const levels = memberType(
      elementType(ctx.expression(attributes.expression)),
      "levels",
    );
    return {
      type: "record",
      values: {
        type: "object",
        fields: {
          value: memberType(elementType(levels), "value"),
          label: "string",
        },
      },
    };
  }
  return {
    type: "object",
    fields: Object.fromEntries(
      attributes.choices.map((attribute) => [
        attribute.name,
        labelledValueType(attribute.levels, ctx),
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
      type: (resource, ctx) => unanswered(selectedType(resource, ctx)),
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
  toHcl(resource, ctx) {
    // The attribute's own indentation, and one value as the shared renderer
    // writes it at that depth.
    const at = /^\s*/.exec(ctx.attribute("v", 0))![0];
    const source = (value: unknown) =>
      ctx.attribute("v", value).slice(at.length + "v = ".length);
    const step = "  ";
    const nest = (text: string) => text.replace(/\n/g, `\n${step}${step}`);
    return ctx.block(
      Object.entries(resource)
        .filter(
          ([key, value]) =>
            key !== "kind" && key !== "name" && value !== undefined,
        )
        .map(([key, value]) => {
          if (key !== "attributes") return ctx.attribute(key, value);
          const attributes = value as ConjointResource["attributes"];
          if (attributes.kind === "expression")
            return ctx.expression(key, attributes.expression);
          const entries = attributes.choices.map((attribute) => {
            const levels =
              attribute.levels.kind === "expression"
                ? attribute.levels.expression
                : nest(source(attribute.levels.choices));
            return [
              `${at}${step}{`,
              `${at}${step}${step}name = ${JSON.stringify(attribute.name)}`,
              `${at}${step}${step}label = ${source(attribute.label)}`,
              `${at}${step}${step}levels = ${levels}`,
              `${at}${step}},`,
            ].join("\n");
          });
          return ctx.expression(key, `[\n${entries.join("\n")}\n${at}]`);
        }),
    );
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

/** `${…}` as hcl2json gives an expression attribute. */
const isExpression = (raw: unknown): raw is string =>
  typeof raw === "string" && /^\$\{[\s\S]+\}$/.test(raw);

/** HCL → IR for `attributes`: a list of attributes or an expression. */
function readAttributes(
  raw: unknown,
  owner: string,
  ctx: HclMapContext,
): unknown {
  if (isExpression(raw))
    return {
      kind: "expression",
      expression: ctx.requireRuntimeExpression(raw, "attributes"),
    };
  if (!Array.isArray(raw))
    throw new HclAttributeError(
      "attributes",
      `${owner} attributes must be a list such as \`[{ name = "brand", label = "Brand", levels = [{ value = "acme", label = "Acme" }] }]\` or an expression such as \`phoneAttributes\``,
    );
  return {
    kind: "static",
    choices: raw.map((attribute) => {
      if (!ctx.isObject(attribute)) return ctx.mapValue(attribute);
      for (const key of Object.keys(attribute))
        if (!ATTRIBUTE_FIELDS.has(key))
          throw new HclAttributeError(
            "attributes",
            `Unknown attribute "${key}" on a conjoint attribute; an attribute has name, label and levels.`,
          );
      return {
        name: ctx.stripInterp(attribute.name),
        label: ctx.readContent(attribute.label),
        levels: readLevels(attribute.levels, ctx),
      };
    }),
  };
}

/** HCL → IR for an attribute's `levels`: a list of levels or an expression. */
function readLevels(raw: unknown, ctx: HclMapContext): unknown {
  if (isExpression(raw))
    return {
      kind: "expression",
      expression: ctx.requireRuntimeExpression(raw, "levels"),
    };
  if (!Array.isArray(raw)) return ctx.mapValue(raw);
  return {
    kind: "static",
    choices: raw.map((level) => {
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
    }),
  };
}
