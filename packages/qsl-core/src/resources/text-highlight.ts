/**
 * `textHighlight` — passage highlighting input (Text Highlighter / hottext).
 *
 * Respondents pick a colored marker (pen) and highlight units in a passage.
 * Tokens are authored primarily as a single passage string (`kind = "text"`);
 * platforms expand that string into word-level units. An explicit
 * `kind = "static"` choice list is the escape hatch for phrase-level splits.
 *
 * Value shape (assign-one):
 *   { [unitKey]: markerValue }
 *   - `kind = "text"`: unitKey is a 1-based word index after platform split
 *   - `kind = "static"`: unitKey is the choice `value`
 */
import { z } from "zod";
import {
  ChoiceSchema,
  ChoiceValueSchema,
  type Choice,
  type ChoiceValue,
} from "../shared/choice.ts";
import { ContentSchema, type Content } from "../shared/content.ts";
import { ExpressionSchema, type Expression } from "../shared/expression.ts";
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

export const TextHighlightTokensSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("text"),
    text: ContentSchema,
    unit: z.literal("word").optional(),
  }),
  z.object({
    kind: z.literal("static"),
    choices: z.array(ChoiceSchema),
  }),
]);

export type TextHighlightTokens =
  | { kind: "text"; text: Content; unit?: "word" }
  | { kind: "static"; choices: Choice[] };

export const TextHighlightMarkerSchema = z.object({
  value: ChoiceValueSchema,
  label: ContentSchema,
  /** Required CSS color for the pen (e.g. `#39B54A`, `green`). */
  color: z.string().min(1),
  showIf: ExpressionSchema.optional(),
});

export type TextHighlightMarker = {
  value: ChoiceValue;
  label: Content;
  color: string;
  showIf?: Expression;
};

export const TextHighlightResourceSchema = z.object({
  kind: z.literal("textHighlight"),
  name: IdentifierSchema,
  tokens: TextHighlightTokensSchema,
  markers: z.array(TextHighlightMarkerSchema).min(1),
  minHighlights: z.number().int().min(0).optional(),
  maxHighlights: z.number().int().min(1).optional(),
  ...INPUT_FIELDS,
  ...RESOURCE_TAG_FIELDS,
});

export type TextHighlightResource = {
  kind: "textHighlight";
  name: Identifier;
  tokens: TextHighlightTokens;
  markers: TextHighlightMarker[];
  minHighlights?: number;
  maxHighlights?: number;
} & InputFields &
  ResourceTags;

export const textHighlightKind: ResourceKindSpec<TextHighlightResource> = {
  kind: "textHighlight",
  schema: TextHighlightResourceSchema,
  description:
    'Text highlighter input. Respondents paint passage units with colored markers. Prefer `tokens = { kind = "text", text = "…" }` for questionnaire passages; use `kind = "static"` only for explicit phrase units. Every marker requires `color`.',
  authoring: "named",
  exposes: { presented: true, value: true, answered: true },
  inputBinding: true,
  outputs: {
    tokens: { available: true },
    markers: { available: true, array: true },
  },
  fromHcl(label, body, ctx) {
    const name = label!;
    if (body["tokens"] === undefined) {
      throw new Error(`textHighlight "${name}" must declare \`tokens\``);
    }
    if (body["markers"] === undefined) {
      throw new Error(`textHighlight "${name}" must declare \`markers\``);
    }
    const tokens = readTextHighlightTokens(name, body["tokens"], ctx);
    const markers = readTextHighlightMarkers(name, body["markers"], ctx);
    const minHighlights = ctx.toNumber(body["minHighlights"]);
    const maxHighlights = ctx.toNumber(body["maxHighlights"]);
    return {
      kind: "textHighlight",
      name,
      ...readInputFields("textHighlight", name, body, ctx),
      tokens,
      markers,
      ...(minHighlights !== undefined ? { minHighlights } : {}),
      ...(maxHighlights !== undefined ? { maxHighlights } : {}),
      ...ctx.readResourceTags(body),
      ...ctx.readContested(body),
    };
  },
  verify(resource, ctx) {
    verifyInputResourceCommon(resource, ctx);

    if (resource.markers.length < 1) {
      ctx.emit({
        path: `${ctx.path}.markers`,
        level: "medium",
        reason: `textHighlight "${resource.name}" must declare at least one marker`,
      });
    }

    for (let i = 0; i < resource.markers.length; i++) {
      const marker = resource.markers[i]!;
      const markerPath = `${ctx.path}.markers[${i}]`;
      ctx.checkPipeReferences(marker.label, `${markerPath}.label`);
      ctx.checkHtmlBalance(marker.label, `${markerPath}.label`);
      if (!marker.color.trim()) {
        ctx.emit({
          path: `${markerPath}.color`,
          level: "medium",
          reason: `textHighlight "${resource.name}" marker[${i}] has an empty color`,
        });
      }
      if (marker.showIf !== undefined) {
        ctx.checkExpressionScope(marker.showIf, `${markerPath}.showIf`);
      }
    }

    if (resource.tokens.kind === "text") {
      ctx.checkPipeReferences(resource.tokens.text, `${ctx.path}.tokens.text`);
      ctx.checkHtmlBalance(resource.tokens.text, `${ctx.path}.tokens.text`);
      if (!resource.tokens.text.trim()) {
        ctx.emit({
          path: `${ctx.path}.tokens.text`,
          level: "low",
          reason: `textHighlight "${resource.name}" tokens.text is blank`,
        });
      }
    } else {
      ctx.visitDataType(
        {
          kind: "matrix",
          rows: { kind: "static", choices: resource.tokens.choices },
          cols: {
            kind: "static",
            choices: resource.markers.map((m) => ({
              value: m.value,
              label: m.label,
              ...(m.showIf !== undefined ? { showIf: m.showIf } : {}),
            })),
          },
          answer: { kind: "pickOne" },
        },
        ctx.path,
        resource.name,
      );
    }

    const { minHighlights, maxHighlights } = resource;
    if (
      minHighlights !== undefined &&
      maxHighlights !== undefined &&
      minHighlights > maxHighlights
    ) {
      ctx.emit({
        path: `${ctx.path}.minHighlights`,
        level: "medium",
        reason: `textHighlight "${resource.name}" minHighlights (${minHighlights}) is greater than maxHighlights (${maxHighlights})`,
      });
    }
  },
};

function readTextHighlightTokens(
  name: string,
  raw: unknown,
  ctx: HclMapContext,
): TextHighlightTokens {
  if (!ctx.isObject(raw)) {
    throw new Error(
      `textHighlight "${name}" tokens must be an object with kind = "text" | "static"`,
    );
  }
  const kind = ctx.stripInterp(raw["kind"]) as string;
  if (kind === "text") {
    const text = ctx.readContent(raw["text"]);
    if (text === undefined) {
      throw new Error(
        `textHighlight "${name}" tokens.kind = "text" requires \`text\``,
      );
    }
    const unitRaw = ctx.stripInterp(raw["unit"]);
    if (unitRaw !== undefined && unitRaw !== "word") {
      throw new Error(
        `textHighlight "${name}" tokens.unit = "${String(unitRaw)}" is unknown (expected "word")`,
      );
    }
    return {
      kind: "text",
      text,
      ...(unitRaw === "word" ? { unit: "word" as const } : {}),
    };
  }
  if (kind === "static") {
    const choicesRaw = raw["choices"];
    if (!Array.isArray(choicesRaw)) {
      throw new Error(
        `textHighlight "${name}" tokens.kind = "static" requires a \`choices\` array`,
      );
    }
    return {
      kind: "static",
      choices: choicesRaw.map((c) => ctx.mapChoice(c)),
    };
  }
  throw new Error(
    `textHighlight "${name}" tokens.kind = "${kind}" is unknown (expected "text" or "static")`,
  );
}

function readTextHighlightMarkers(
  name: string,
  raw: unknown,
  ctx: HclMapContext,
): TextHighlightMarker[] {
  if (!Array.isArray(raw)) {
    throw new Error(`textHighlight "${name}" markers must be an array`);
  }
  if (raw.length < 1) {
    throw new Error(`textHighlight "${name}" must declare at least one marker`);
  }
  return raw.map((item, i) => {
    if (!ctx.isObject(item)) {
      throw new Error(
        `textHighlight "${name}" markers[${i}] must be an object`,
      );
    }
    const value = ctx.stripInterp(item["value"]) as ChoiceValue;
    if (value === undefined || value === null || value === "") {
      throw new Error(
        `textHighlight "${name}" markers[${i}] must declare \`value\``,
      );
    }
    const label = ctx.readContent(item["label"]);
    if (label === undefined) {
      throw new Error(
        `textHighlight "${name}" markers[${i}] must declare \`label\``,
      );
    }
    const colorRaw = ctx.stripInterp(item["color"]);
    if (colorRaw === undefined || colorRaw === null) {
      throw new Error(
        `textHighlight "${name}" markers[${i}] must declare \`color\``,
      );
    }
    const color = String(colorRaw).trim();
    if (!color) {
      throw new Error(
        `textHighlight "${name}" markers[${i}] must declare a non-empty \`color\``,
      );
    }
    const showIf =
      item["showIf"] !== undefined
        ? ctx.requireRuntimeExpression(item["showIf"], `markers[${i}].showIf`)
        : undefined;
    return {
      value,
      label,
      color,
      ...(showIf !== undefined ? { showIf } : {}),
    };
  });
}
