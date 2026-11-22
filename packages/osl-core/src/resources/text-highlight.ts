/**
 * `textHighlight` — the respondent marks units of a passage with pens.
 *
 *   textHighlight "Q20" {
 *     prompt = "Highlight what you like in green and what you dislike in red."
 *     text   = "[Our new cleaner](#cleaner) removes [tough stains](#stains) in [one wipe](#wipe)."
 *     markers = [
 *       { value = "like",    label = "Like",    color = "#39B54A" },
 *       { value = "dislike", label = "Dislike", color = "#E5484D" }
 *     ]
 *     min = 1
 *   }
 *
 * `text` is a highlight passage (see `shared/highlight-text.ts`): every unit
 * is a Markdown link whose target is `#key`, and everything outside a unit is
 * shown but cannot be marked. The survey fixes the units; a host never splits
 * text. A marker's `color`, when given, is the pen a host must use. `min` and
 * `max` count the units marked.
 */
import { z } from "zod";
import { ChoiceValueSchema } from "../shared/choice.ts";
import { ContentSchema } from "../shared/content.ts";
import { expressionField } from "../shared/expression.ts";
import {
  HighlightTextSchema,
  highlightUnits,
} from "../shared/highlight-text.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import { INPUT_FIELDS } from "../shared/input-fields.ts";
import {
  unanswered,
  unionType,
  valueTypeOf,
  type ValueType,
} from "../expressions/value-types.ts";
import { defineResource } from "./definition.ts";
import {
  readResearchQuestionFields,
  researchQuestionFields,
  researchQuestionStatus,
  verifyResearchQuestion,
} from "./research-question.ts";
import type { HclMapContext } from "./registry.ts";

/** A pen: its value, its label and, optionally, the colour a host must use. */
export const TextHighlightMarkerSchema = z
  .object({
    value: ChoiceValueSchema,
    label: ContentSchema,
    /** `#RRGGBB`. Left out, the host chooses. */
    color: z
      .string()
      .regex(
        /^#[0-9A-Fa-f]{6}$/,
        "a marker's color is a hex value such as #39B54A",
      )
      .optional(),
    /** Offers the pen only while true. */
    when: expressionField("boolean").optional(),
  })
  .strict();

/** @public */
export const TextHighlightResourceSchema = z
  .object({
    kind: z.literal("textHighlight"),
    name: IdentifierSchema,
    ...researchQuestionFields("textHighlight", ["required", "range"]),
    optional: INPUT_FIELDS.optional,
    /** The passage; its `[phrase](#key)` links are the units. */
    text: HighlightTextSchema,
    markers: z
      .array(TextHighlightMarkerSchema)
      .min(1)
      .superRefine((markers, ctx) => {
        const seen = new Set<string>();
        markers.forEach((marker, i) => {
          const key = `${typeof marker.value}:${JSON.stringify(marker.value)}`;
          if (seen.has(key))
            ctx.addIssue({
              code: "custom",
              path: [i, "value"],
              message: "textHighlight marker values must be unique",
            });
          seen.add(key);
        });
      }),
    /** Fewest units marked in a nonempty answer; defaults to 1. */
    min: z.number().int().positive().optional(),
    /** Most units marked. */
    max: z.number().int().positive().optional(),
  })
  .superRefine((resource, ctx) => {
    if (
      resource.min !== undefined &&
      resource.max !== undefined &&
      resource.min > resource.max
    )
      ctx.addIssue({
        code: "custom",
        path: ["min"],
        message: "min must not exceed max",
      });
  });

/** @public */
export type TextHighlightResource = z.infer<typeof TextHighlightResourceSchema>;

/** Each unit's key to the marker applied, or null. */
function valueType(resource: TextHighlightResource): ValueType {
  const marker = unionType(
    ...resource.markers.map((entry) => valueTypeOf(entry.value)),
    "null",
  );
  const keys = highlightUnits(resource.text).units.map((unit) => unit.key);
  return keys.length
    ? {
        type: "object",
        fields: Object.fromEntries(keys.map((key) => [key, marker])),
      }
    : { type: "record", values: marker };
}

export const textHighlightKind = defineResource<TextHighlightResource>({
  kind: "textHighlight",
  schema: TextHighlightResourceSchema,
  description:
    "Text highlighter. The respondent marks units of a passage with pens: `text` writes each unit as a Markdown link `[phrase](#key)`, `markers` are the pens, `min` and `max` count the units marked.",
  authoring: "named",
  inputBinding: true,
  members: {
    value: {
      schema: z.record(z.string(), ChoiceValueSchema.nullable()).nullable(),
      description:
        "Each unit's key mapped to the value of the marker applied to it, or null for an unmarked unit; null when the question was not answered.",
      example: "Q20.value.stains",
      type: (resource) => unanswered(valueType(resource)),
    },
    ...researchQuestionStatus("Q20"),
  },
  fromHcl(label, body, ctx) {
    const name = label!;
    const owner = `textHighlight "${name}"`;
    for (const field of ["text", "markers"])
      if (body[field] === undefined)
        throw new Error(`${owner} must declare \`${field}\``);
    return {
      kind: "textHighlight",
      name,
      ...readResearchQuestionFields("textHighlight", name, body, ctx),
      // Required is the default: only an explicit `optional = true` is kept.
      ...(body.optional !== undefined &&
      ctx.stripInterp(body.optional) !== false
        ? { optional: ctx.stripInterp(body.optional) }
        : {}),
      text: ctx.readContent(body.text),
      markers: readMarkers(body.markers, ctx),
      ...(body.min !== undefined ? { min: ctx.mapValue(body.min) } : {}),
      ...(body.max !== undefined ? { max: ctx.mapValue(body.max) } : {}),
    } as TextHighlightResource;
  },
  verify(resource, ctx) {
    verifyResearchQuestion(resource, ctx);
    const path = `${ctx.path}.text`;
    const { units, issues } = highlightUnits(resource.text);
    for (const reason of issues) ctx.emit({ path, level: "low", reason });
    const seen = new Set<string>();
    for (const unit of units) {
      if (seen.has(unit.key))
        ctx.emit({
          path,
          level: "low",
          reason: `unit key "${unit.key}" is used twice; every unit needs its own key`,
        });
      seen.add(unit.key);
    }
    if (units.length < 2)
      ctx.emit({
        path,
        level: "low",
        reason: `textHighlight "${resource.name}" has ${units.length === 0 ? "no units" : "one unit"}; write at least two, each as a link [phrase](#key)`,
      });
    else if (resource.min !== undefined && resource.min > seen.size)
      ctx.emit({
        path: `${ctx.path}.min`,
        level: "low",
        reason: `min is ${resource.min}, but the text has only ${seen.size} units`,
      });
  },
});

function readMarkers(raw: unknown, ctx: HclMapContext): unknown {
  if (!Array.isArray(raw)) return ctx.mapValue(raw);
  return raw.map((marker) => {
    if (!ctx.isObject(marker)) return ctx.mapValue(marker);
    return Object.fromEntries(
      Object.entries(marker).map(([key, value]) => [
        key,
        key === "label"
          ? ctx.readContent(value)
          : key === "when"
            ? ctx.requireRuntimeExpression(value, "markers.when")
            : ctx.stripInterp(value),
      ]),
    );
  });
}
