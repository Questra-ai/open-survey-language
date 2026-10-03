import { arrayType } from "../expressions/value-types.ts";
/**
 * `cross` — Sawtooth-aligned CBC design. Owns a per-respondent assignment
 * of profile tuples drawn from a Cartesian product of attribute levels.
 *
 * Selection axes (Sawtooth vocabulary):
 *   - `conceptsPerTask` — concepts (profiles) per choice task
 *   - `tasksPerVersion` — choice tasks per questionnaire version
 *   - `versions` — number of experimental design versions (1…999)
 *
 * Each profile is an object whose keys are attribute names and values
 * are the chosen level values. The output of a `cross` resource is
 * `Tuple[][]` of length `tasksPerVersion`, each inner array of length
 * `conceptsPerTask`. Downstream consumers reference `<name>.assigned`.
 *
 * Generate mode:
 *
 *   cross "pricingDesign" {
 *     conceptsPerTask   = 3
 *     tasksPerVersion   = 12
 *     versions          = 100
 *     strategy          = { algorithm = "balancedOverlap" }
 *     …
 *   }
 *
 * Import mode (matrix from a resolved `file` asset). Dimensions are
 * still authored — adapters use them for platform attrs and do not
 * open the file at transpile time:
 *
 *   file "pricingCbcDesign" {
 *     source   = "questra://files/…"
 *     mimeType = "text/csv"
 *   }
 *   cross "pricingDesign" {
 *     designFile        = pricingCbcDesign
 *     conceptsPerTask   = 3
 *     tasksPerVersion   = 12
 *     versions          = 100
 *     versionAssignment = "leastFill"
 *     attribute "brand" { … }
 *     attribute "price" { … }
 *   }
 */
import { z } from "zod";
import { ChoiceValueSchema, type ChoiceValue } from "../shared/choice.ts";
import { ContentSchema, type Content } from "../shared/content.ts";
import {
  ContestedAnnotationsSchema,
  type ContestedAnnotations,
} from "../shared/contested.ts";
import { type Identifier, IdentifierSchema } from "../shared/identifier.ts";
import {
  RESOURCE_TAG_FIELDS,
  type ResourceTags,
} from "../shared/resource-tags.ts";
import {
  CrossStrategySchema,
  CrossVersionAssignmentSchema,
  type CrossStrategy,
  type CrossVersionAssignment,
} from "../shared/selection-strategy.ts";
import type { HclMapContext, ResourceKindSpec } from "./registry.ts";

const MAX_VERSIONS = 999;

const CrossOverlapSchema = z.enum(["minimal", "balanced", "random"]);
export type CrossOverlap = z.infer<typeof CrossOverlapSchema>;

const CrossLevelSchema = z.object({
  value: ChoiceValueSchema,
  label: ContentSchema.optional(),
});
export type CrossLevel = {
  value: ChoiceValue;
  label?: Content;
};

const CrossAttributeSchema = z.object({
  name: IdentifierSchema,
  label: ContentSchema.optional(),
  levels: z.array(CrossLevelSchema).min(2),
  /**
   * Whether to randomize the visual ordering of this attribute's levels
   * across tasks. Defaults to true for non-monotonic attributes; set
   * `false` to freeze the order (e.g. price ladders).
   */
  randomize: z.boolean().optional(),
  /**
   * Per-attribute design-matrix overlap (Sawtooth mixed-overlap).
   * Orthogonal to `randomize` (display order).
   */
  overlap: CrossOverlapSchema.optional(),
});
export type CrossAttribute = {
  name: Identifier;
  label?: Content;
  levels: CrossLevel[];
  randomize?: boolean;
  overlap?: CrossOverlap;
};

/**
 * A prohibit rule is a sparse map from attribute name → level value:
 * "this combination is forbidden in any generated profile". Multiple
 * prohibits compose disjunctively.
 */
const CrossProhibitSchema = z.record(z.string(), ChoiceValueSchema);
export type CrossProhibit = Record<string, ChoiceValue>;

const CrossPartialProfileSchema = z.object({
  attributesShown: z.number().int().min(1),
  alwaysShow: z.array(IdentifierSchema).optional(),
});
export type CrossPartialProfile = {
  attributesShown: number;
  alwaysShow?: Identifier[];
};

/** One holdout/fixed task (Version 0): concepts with full attribute maps. */
const CrossHoldoutSchema = z.object({
  concepts: z.array(z.record(z.string(), ChoiceValueSchema)).min(1),
});
export type CrossHoldout = {
  concepts: Array<Record<string, ChoiceValue>>;
};

/**
 * Alternative-specific rule. `showWhen` keys are level **values** (stringified
 * for map keys); values are conditional attribute names.
 */
const CrossAlternativeSpecificRuleSchema = z.object({
  primary: IdentifierSchema,
  showWhen: z.record(z.string(), z.array(IdentifierSchema)),
});
export type CrossAlternativeSpecificRule = {
  primary: Identifier;
  showWhen: Record<string, Identifier[]>;
};

const CrossAlternativeSpecificSchema = z.object({
  rules: z.array(CrossAlternativeSpecificRuleSchema).min(1),
});
export type CrossAlternativeSpecific = {
  rules: CrossAlternativeSpecificRule[];
};

/** MIME types accepted for `cross.designFile` assets. */
export const CROSS_DESIGN_FILE_MIME_TYPES = [
  "text/csv",
  "text/tab-separated-values",
  "text/plain",
] as const;

export const CROSS_DESIGN_FILE_MIME_SET: ReadonlySet<string> = new Set(
  CROSS_DESIGN_FILE_MIME_TYPES,
);

export const CrossResourceSchema = z
  .object({
    kind: z.literal("cross"),
    name: IdentifierSchema,
    attributes: z.array(CrossAttributeSchema).min(2),
    prohibits: z.array(CrossProhibitSchema).optional(),
    /** Concepts (profiles) per choice task — required in both modes. */
    conceptsPerTask: z.number().int().min(1),
    /** Choice tasks per questionnaire version — required in both modes. */
    tasksPerVersion: z.number().int().min(1),
    /** Experimental design versions (`1…999`) — required in both modes. */
    versions: z.number().int().min(1).max(MAX_VERSIONS),
    /**
     * Generate-mode algorithm. Omitted in import mode; defaults to
     * balancedOverlap when generating and the author omits it.
     */
    strategy: CrossStrategySchema.optional(),
    /**
     * Import mode: name of a program `file` asset holding the design-file
     * body. Mutually exclusive with `strategy` / generation knobs.
     * Dimensions above must still be authored (adapters reference the
     * file; they do not parse it for structural metadata).
     */
    designFile: IdentifierSchema.optional(),
    /**
     * How respondents are mapped onto design versions at fielding.
     * Orthogonal to `strategy`. Omitted means `"leastFill"`.
     */
    versionAssignment: CrossVersionAssignmentSchema.optional(),
    partialProfile: CrossPartialProfileSchema.optional(),
    holdouts: z.array(CrossHoldoutSchema).optional(),
    alternativeSpecific: CrossAlternativeSpecificSchema.optional(),
    contested: ContestedAnnotationsSchema,
    ...RESOURCE_TAG_FIELDS,
  })
  .superRefine((resource, ctx) => {
    const importMode = resource.designFile !== undefined;

    if (importMode) {
      if (resource.strategy !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["strategy"],
          message:
            "cross with designFile cannot declare strategy (matrix comes from the file)",
        });
      }
      if (resource.prohibits !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["prohibits"],
          message:
            "cross with designFile cannot declare prohibits (matrix comes from the file)",
        });
      }
      if (resource.partialProfile !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["partialProfile"],
          message:
            "cross with designFile cannot declare partialProfile (matrix comes from the file)",
        });
      }
      if (resource.holdouts !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["holdouts"],
          message:
            "cross with designFile cannot declare holdouts (matrix comes from the file)",
        });
      }
      if (resource.alternativeSpecific !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["alternativeSpecific"],
          message:
            "cross with designFile cannot declare alternativeSpecific (matrix comes from the file)",
        });
      }
    }

    const seenAttrNames = new Set<string>();
    const attrIndex = new Map<string, Set<string>>();
    const attrOrder = new Map<string, number>();

    resource.attributes.forEach((attr, ai) => {
      if (seenAttrNames.has(attr.name)) {
        ctx.addIssue({
          code: "custom",
          path: ["attributes", ai, "name"],
          message: `cross attribute "${attr.name}" is declared more than once`,
        });
      }
      seenAttrNames.add(attr.name);
      attrOrder.set(attr.name, ai);
      const levelValues = new Set<string>();
      attr.levels.forEach((lvl, li) => {
        const key = String(lvl.value);
        if (levelValues.has(key)) {
          ctx.addIssue({
            code: "custom",
            path: ["attributes", ai, "levels", li, "value"],
            message: `cross attribute "${attr.name}" level value "${key}" is declared more than once`,
          });
        }
        levelValues.add(key);
      });
      attrIndex.set(attr.name, levelValues);
    });

    if (resource.prohibits) {
      resource.prohibits.forEach((prohibit, pi) => {
        const keys = Object.keys(prohibit);
        if (keys.length === 0) {
          ctx.addIssue({
            code: "custom",
            path: ["prohibits", pi],
            message: "prohibit block must reference at least one attribute",
          });
          return;
        }
        for (const attrName of keys) {
          const known = attrIndex.get(attrName);
          if (!known) {
            ctx.addIssue({
              code: "custom",
              path: ["prohibits", pi, attrName],
              message: `prohibit references unknown attribute "${attrName}"`,
            });
            continue;
          }
          const value = prohibit[attrName];
          if (value !== undefined && !known.has(String(value))) {
            ctx.addIssue({
              code: "custom",
              path: ["prohibits", pi, attrName],
              message: `prohibit "${attrName} = ${String(value)}" references a level not declared on attribute "${attrName}"`,
            });
          }
        }
      });
    }

    if (resource.partialProfile) {
      const shown = resource.partialProfile.attributesShown;
      if (shown > resource.attributes.length) {
        ctx.addIssue({
          code: "custom",
          path: ["partialProfile", "attributesShown"],
          message: `partialProfile.attributesShown (${shown}) cannot exceed attribute count (${resource.attributes.length})`,
        });
      }
      const always = resource.partialProfile.alwaysShow ?? [];
      if (always.length > shown) {
        ctx.addIssue({
          code: "custom",
          path: ["partialProfile", "alwaysShow"],
          message:
            "partialProfile.alwaysShow length cannot exceed attributesShown",
        });
      }
      const seenAlways = new Set<string>();
      always.forEach((name, i) => {
        if (!attrIndex.has(name)) {
          ctx.addIssue({
            code: "custom",
            path: ["partialProfile", "alwaysShow", i],
            message: `partialProfile.alwaysShow references unknown attribute "${name}"`,
          });
        }
        if (seenAlways.has(name)) {
          ctx.addIssue({
            code: "custom",
            path: ["partialProfile", "alwaysShow", i],
            message: `partialProfile.alwaysShow duplicates attribute "${name}"`,
          });
        }
        seenAlways.add(name);
      });
    }

    if (resource.holdouts) {
      resource.holdouts.forEach((holdout, hi) => {
        if (holdout.concepts.length !== resource.conceptsPerTask) {
          ctx.addIssue({
            code: "custom",
            path: ["holdouts", hi, "concepts"],
            message: `holdout concepts length (${holdout.concepts.length}) must equal conceptsPerTask (${resource.conceptsPerTask})`,
          });
        }
        holdout.concepts.forEach((concept, ci) => {
          for (const attrName of attrIndex.keys()) {
            if (!(attrName in concept)) {
              ctx.addIssue({
                code: "custom",
                path: ["holdouts", hi, "concepts", ci],
                message: `holdout concept missing attribute "${attrName}"`,
              });
            }
          }
          for (const [attrName, value] of Object.entries(concept)) {
            const known = attrIndex.get(attrName);
            if (!known) {
              ctx.addIssue({
                code: "custom",
                path: ["holdouts", hi, "concepts", ci, attrName],
                message: `holdout concept references unknown attribute "${attrName}"`,
              });
              continue;
            }
            if (!known.has(String(value))) {
              ctx.addIssue({
                code: "custom",
                path: ["holdouts", hi, "concepts", ci, attrName],
                message: `holdout "${attrName} = ${String(value)}" is not a declared level`,
              });
            }
          }
        });
      });
    }

    if (resource.alternativeSpecific) {
      resource.alternativeSpecific.rules.forEach((rule, ri) => {
        const primaryIndex = attrOrder.get(rule.primary);
        if (primaryIndex === undefined) {
          ctx.addIssue({
            code: "custom",
            path: ["alternativeSpecific", "rules", ri, "primary"],
            message: `alternativeSpecific primary "${rule.primary}" is not an attribute`,
          });
          return;
        }
        const primaryLevels = attrIndex.get(rule.primary)!;
        for (const [levelKey, names] of Object.entries(rule.showWhen)) {
          if (!primaryLevels.has(levelKey)) {
            ctx.addIssue({
              code: "custom",
              path: ["alternativeSpecific", "rules", ri, "showWhen", levelKey],
              message: `alternativeSpecific showWhen key "${levelKey}" is not a level of "${rule.primary}"`,
            });
          }
          for (const condName of names) {
            if (condName === rule.primary) {
              ctx.addIssue({
                code: "custom",
                path: [
                  "alternativeSpecific",
                  "rules",
                  ri,
                  "showWhen",
                  levelKey,
                ],
                message: `conditional "${condName}" cannot be the primary itself`,
              });
              continue;
            }
            const condIndex = attrOrder.get(condName);
            if (condIndex === undefined) {
              ctx.addIssue({
                code: "custom",
                path: [
                  "alternativeSpecific",
                  "rules",
                  ri,
                  "showWhen",
                  levelKey,
                ],
                message: `alternativeSpecific references unknown attribute "${condName}"`,
              });
              continue;
            }
            if (condIndex <= primaryIndex) {
              ctx.addIssue({
                code: "custom",
                path: [
                  "alternativeSpecific",
                  "rules",
                  ri,
                  "showWhen",
                  levelKey,
                ],
                message: `primary "${rule.primary}" must appear before conditional "${condName}" in attributes`,
              });
            }
          }
        }
      });
    }
  });

export type CrossResource = {
  kind: "cross";
  name: Identifier;
  attributes: CrossAttribute[];
  prohibits?: CrossProhibit[];
  conceptsPerTask: number;
  tasksPerVersion: number;
  versions: number;
  strategy?: CrossStrategy;
  /** Import mode: `file` asset name holding the design-file body. */
  designFile?: Identifier;
  versionAssignment?: CrossVersionAssignment;
  partialProfile?: CrossPartialProfile;
  holdouts?: CrossHoldout[];
  alternativeSpecific?: CrossAlternativeSpecific;
  contested?: ContestedAnnotations;
} & ResourceTags;

export const crossKind: ResourceKindSpec<CrossResource> = {
  kind: "cross",
  schema: CrossResourceSchema as unknown as z.ZodType<CrossResource>,
  description:
    "Sawtooth-aligned CBC design. Generate a matrix (`strategy` + dimensions) or import one via `designFile` (a resolved `file` asset). Downstream consumers reference `<name>.assigned`.",
  authoring: "named",
  exposes: { presented: false, value: false, answered: false },
  outputs: { assigned: { available: true, array: true } },
  hclAttributes: { omit: ["holdouts"] },
  outputType(_resource, member) {
    // Imported/generated tuple contents remain runtime-dependent; task/profile dimensions are known.
    if (member === "assigned")
      return arrayType(arrayType({ type: "object", fields: {}, open: true }));
  },
  fromHcl(label, body, ctx) {
    const name = label!;
    rejectLegacyCrossFields(name, body);

    const designFile =
      body["designFile"] !== undefined
        ? (ctx.stripInterp(body["designFile"]) as string | undefined)
        : undefined;
    if (body["designFile"] !== undefined && !designFile) {
      throw new Error(
        `cross "${name}" designFile must be a non-empty file asset name`,
      );
    }

    const importMode = designFile !== undefined;
    if (importMode) {
      rejectImportModeGenerationFields(name, body);
    }

    const conceptsPerTask = ctx.toNumber(body["conceptsPerTask"]);
    if (conceptsPerTask === undefined) {
      throw new Error(
        `cross "${name}" must declare \`conceptsPerTask = <int >= 1>\``,
      );
    }
    const tasksPerVersion = ctx.toNumber(body["tasksPerVersion"]);
    if (tasksPerVersion === undefined) {
      throw new Error(
        `cross "${name}" must declare \`tasksPerVersion = <int >= 1>\``,
      );
    }
    const versions = ctx.toNumber(body["versions"]);
    if (versions === undefined) {
      throw new Error(`cross "${name}" must declare \`versions = <int >= 1>\``);
    }
    if (versions > MAX_VERSIONS) {
      throw new Error(`cross "${name}" versions must be ≤ ${MAX_VERSIONS}`);
    }

    const attributes = readCrossAttributes(name, body, ctx);
    const prohibits = importMode
      ? undefined
      : readCrossProhibits(name, body, ctx);
    const strategy = importMode
      ? undefined
      : readCrossStrategy(name, body["strategy"], ctx);
    const versionAssignment =
      body["versionAssignment"] !== undefined
        ? readVersionAssignment(name, body["versionAssignment"], ctx)
        : undefined;
    const partialProfile = importMode
      ? undefined
      : readPartialProfile(name, body, ctx);
    const holdouts = importMode ? undefined : readHoldouts(name, body, ctx);
    const alternativeSpecific = importMode
      ? undefined
      : readAlternativeSpecific(name, body, ctx);
    const tags = ctx.readResourceTags(body);

    return {
      kind: "cross",
      name,
      conceptsPerTask,
      tasksPerVersion,
      versions,
      attributes,
      ...(prohibits !== undefined ? { prohibits } : {}),
      ...(strategy !== undefined ? { strategy } : {}),
      ...(designFile !== undefined ? { designFile } : {}),
      ...(versionAssignment !== undefined ? { versionAssignment } : {}),
      ...(partialProfile !== undefined ? { partialProfile } : {}),
      ...(holdouts !== undefined ? { holdouts } : {}),
      ...(alternativeSpecific !== undefined ? { alternativeSpecific } : {}),
      ...ctx.readContested(body),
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
    if (resource.designFile !== undefined) {
      const kind = ctx.scope.declared.get(resource.designFile);
      if (kind === undefined) {
        ctx.emit({
          path: `${ctx.path}.designFile`,
          level: "low",
          reason: `cross.designFile "${resource.designFile}" is not a declared resource`,
        });
      } else if (kind !== "file") {
        ctx.emit({
          path: `${ctx.path}.designFile`,
          level: "low",
          reason: `cross.designFile "${resource.designFile}" must reference a file asset (found kind "${kind}")`,
        });
      }
    }
    ctx.scope.declared.set(resource.name, "cross");
  },
};

function rejectLegacyCrossFields(
  name: string,
  body: Record<string, unknown>,
): void {
  if (body["pickN"] !== undefined) {
    throw new Error(
      `cross "${name}" no longer accepts \`pickN\` — use \`conceptsPerTask\``,
    );
  }
  if (body["rounds"] !== undefined) {
    throw new Error(
      `cross "${name}" no longer accepts \`rounds\` — use \`tasksPerVersion\``,
    );
  }
  if (body["assignmentStrategy"] !== undefined) {
    throw new Error(
      `cross "${name}" no longer accepts \`assignmentStrategy\` — use \`versionAssignment = "leastFill" | "quota"\``,
    );
  }
}

function rejectImportModeGenerationFields(
  name: string,
  body: Record<string, unknown>,
): void {
  if (body["strategy"] !== undefined) {
    throw new Error(
      `cross "${name}" with designFile cannot declare strategy (matrix comes from the file)`,
    );
  }
  if (body["prohibit"] !== undefined || body["prohibits"] !== undefined) {
    throw new Error(
      `cross "${name}" with designFile cannot declare prohibits (matrix comes from the file)`,
    );
  }
  if (body["partialProfile"] !== undefined) {
    throw new Error(
      `cross "${name}" with designFile cannot declare partialProfile (matrix comes from the file)`,
    );
  }
  if (body["holdout"] !== undefined) {
    throw new Error(
      `cross "${name}" with designFile cannot declare holdouts (matrix comes from the file)`,
    );
  }
  if (body["alternativeSpecific"] !== undefined) {
    throw new Error(
      `cross "${name}" with designFile cannot declare alternativeSpecific (matrix comes from the file)`,
    );
  }
}

function readCrossAttributes(
  name: string,
  body: Record<string, unknown>,
  ctx: HclMapContext,
): CrossAttribute[] {
  const blockForm = body["attribute"];
  if (ctx.isObject(blockForm)) {
    const out: CrossAttribute[] = [];
    for (const [attrName, candidates] of Object.entries(blockForm)) {
      if (!Array.isArray(candidates)) continue;
      for (const candidate of candidates) {
        if (!ctx.isObject(candidate)) continue;
        out.push(mapAttributeBlock(name, attrName, candidate, ctx));
      }
    }
    if (out.length > 0) return out;
  }

  const inline = body["attributes"];
  if (Array.isArray(inline) && inline.length > 0) {
    return inline.map((raw, i) => mapAttributeInline(name, raw, ctx, i));
  }

  throw new Error(
    `cross "${name}" must declare attributes via inline \`attributes = [...]\` or repeated \`attribute "<name>" {}\` blocks`,
  );
}

function mapAttributeBlock(
  resourceName: string,
  attrName: string,
  raw: Record<string, unknown>,
  ctx: HclMapContext,
): CrossAttribute {
  const label = ctx.readContent(raw["label"]);
  const levels = readAttributeLevels(resourceName, attrName, raw, ctx);
  const randomize =
    typeof raw["randomize"] === "boolean"
      ? (raw["randomize"] as boolean)
      : undefined;
  const overlap = readOverlap(resourceName, attrName, raw["overlap"], ctx);
  return {
    name: attrName,
    ...(label !== undefined ? { label } : {}),
    levels,
    ...(randomize !== undefined ? { randomize } : {}),
    ...(overlap !== undefined ? { overlap } : {}),
  };
}

function mapAttributeInline(
  resourceName: string,
  raw: unknown,
  ctx: HclMapContext,
  index: number,
): CrossAttribute {
  if (!ctx.isObject(raw)) {
    throw new Error(
      `cross "${resourceName}" attributes[${index}] must be an object`,
    );
  }
  const attrName = ctx.stripInterp(raw["name"]) as string | undefined;
  if (!attrName) {
    throw new Error(
      `cross "${resourceName}" attributes[${index}].name is required`,
    );
  }
  const label = ctx.readContent(raw["label"]);
  const levelsRaw = raw["levels"];
  if (!Array.isArray(levelsRaw) || levelsRaw.length === 0) {
    throw new Error(
      `cross "${resourceName}" attribute "${attrName}" must declare \`levels = [...]\``,
    );
  }
  const levels = levelsRaw.map((lv, li) =>
    mapLevel(resourceName, attrName, lv, ctx, li),
  );
  const randomize =
    typeof raw["randomize"] === "boolean"
      ? (raw["randomize"] as boolean)
      : undefined;
  const overlap = readOverlap(resourceName, attrName, raw["overlap"], ctx);
  return {
    name: attrName,
    ...(label !== undefined ? { label } : {}),
    levels,
    ...(randomize !== undefined ? { randomize } : {}),
    ...(overlap !== undefined ? { overlap } : {}),
  };
}

function readOverlap(
  resourceName: string,
  attrName: string,
  raw: unknown,
  ctx: HclMapContext,
): CrossOverlap | undefined {
  if (raw === undefined) return undefined;
  const value = ctx.stripInterp(raw) as string;
  if (value !== "minimal" && value !== "balanced" && value !== "random") {
    throw new Error(
      `cross "${resourceName}" attribute "${attrName}" overlap = "${value}" is invalid (use "minimal" / "balanced" / "random")`,
    );
  }
  return value;
}

function readAttributeLevels(
  resourceName: string,
  attrName: string,
  body: Record<string, unknown>,
  ctx: HclMapContext,
): CrossLevel[] {
  const blockLevels = body["level"];
  if (Array.isArray(blockLevels) && blockLevels.length > 0) {
    return blockLevels.map((lv, li) =>
      mapLevel(resourceName, attrName, lv, ctx, li),
    );
  }
  const inline = body["levels"];
  if (Array.isArray(inline) && inline.length > 0) {
    return inline.map((lv, li) =>
      mapLevel(resourceName, attrName, lv, ctx, li),
    );
  }
  throw new Error(
    `cross "${resourceName}" attribute "${attrName}" must declare levels via inline \`levels = [...]\` or repeated \`level {}\` blocks`,
  );
}

function mapLevel(
  resourceName: string,
  attrName: string,
  raw: unknown,
  ctx: HclMapContext,
  index: number,
): CrossLevel {
  if (!ctx.isObject(raw)) {
    throw new Error(
      `cross "${resourceName}" attribute "${attrName}" level[${index}] must be an object`,
    );
  }
  const value = ctx.stripInterp(raw["value"]) as
    string | number | boolean | undefined;
  if (value === undefined) {
    throw new Error(
      `cross "${resourceName}" attribute "${attrName}" level[${index}].value is required`,
    );
  }
  const label = ctx.readContent(raw["label"]);
  return {
    value,
    ...(label !== undefined ? { label } : {}),
  };
}

function readCrossProhibits(
  resourceName: string,
  body: Record<string, unknown>,
  ctx: HclMapContext,
): CrossProhibit[] | undefined {
  const blockProhibits = body["prohibit"];
  const blockList = Array.isArray(blockProhibits) ? blockProhibits : [];
  const inline = body["prohibits"];
  const inlineList = Array.isArray(inline) ? inline : [];
  const all = [...blockList, ...inlineList];
  if (all.length === 0) return undefined;
  return all.map((entry, i) => mapProhibit(resourceName, entry, ctx, i));
}

function mapProhibit(
  resourceName: string,
  raw: unknown,
  ctx: HclMapContext,
  index: number,
): CrossProhibit {
  if (!ctx.isObject(raw)) {
    throw new Error(
      `cross "${resourceName}" prohibit[${index}] must be an object mapping attribute names to level values`,
    );
  }
  const out: CrossProhibit = {};
  for (const [attrName, value] of Object.entries(raw)) {
    out[attrName] = ctx.stripInterp(value) as string | number | boolean;
  }
  return out;
}

function readCrossStrategy(
  name: string,
  raw: unknown,
  ctx: HclMapContext,
): CrossStrategy {
  if (raw === undefined) {
    return { algorithm: "balancedOverlap" };
  }
  if (!ctx.isObject(raw)) {
    throw new Error(
      `cross "${name}" strategy must be an object \`{ algorithm = "..." }\``,
    );
  }
  if (raw["family"] !== undefined) {
    throw new Error(
      `cross "${name}" strategy no longer uses \`family\` / \`method\` — use \`algorithm = "balancedOverlap" | "completeEnumeration" | "shortcut" | "random"\``,
    );
  }
  const algorithm =
    (ctx.stripInterp(raw["algorithm"]) as string | undefined) ??
    "balancedOverlap";
  if (
    algorithm !== "balancedOverlap" &&
    algorithm !== "completeEnumeration" &&
    algorithm !== "shortcut" &&
    algorithm !== "random"
  ) {
    throw new Error(
      `cross "${name}" strategy.algorithm = "${algorithm}" is unknown (expected "balancedOverlap" / "completeEnumeration" / "shortcut" / "random")`,
    );
  }
  return { algorithm };
}

function readVersionAssignment(
  name: string,
  raw: unknown,
  ctx: HclMapContext,
): CrossVersionAssignment {
  const value = ctx.stripInterp(raw) as string;
  if (value !== "leastFill" && value !== "quota") {
    throw new Error(
      `cross "${name}" versionAssignment = "${value}" is unknown (expected "leastFill" / "quota")`,
    );
  }
  return value;
}

function readPartialProfile(
  name: string,
  body: Record<string, unknown>,
  ctx: HclMapContext,
): CrossPartialProfile | undefined {
  const raw = unwrapSingletonBlock(body["partialProfile"]);
  if (raw === undefined) return undefined;
  if (!ctx.isObject(raw)) {
    throw new Error(
      `cross "${name}" partialProfile must be a block with attributesShown`,
    );
  }
  const attributesShown = ctx.toNumber(raw["attributesShown"]);
  if (attributesShown === undefined) {
    throw new Error(
      `cross "${name}" partialProfile.attributesShown is required`,
    );
  }
  const alwaysRaw = raw["alwaysShow"];
  const alwaysShow = Array.isArray(alwaysRaw)
    ? alwaysRaw.map((entry, i) => {
        const s = ctx.stripInterp(entry) as string | undefined;
        if (!s) {
          throw new Error(
            `cross "${name}" partialProfile.alwaysShow[${i}] must be a non-empty attribute name`,
          );
        }
        return s;
      })
    : undefined;
  return {
    attributesShown,
    ...(alwaysShow !== undefined ? { alwaysShow } : {}),
  };
}

function readHoldouts(
  name: string,
  body: Record<string, unknown>,
  ctx: HclMapContext,
): CrossHoldout[] | undefined {
  const raw = body["holdout"];
  if (raw === undefined) return undefined;
  const blocks = Array.isArray(raw) ? raw : [raw];
  const out: CrossHoldout[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (!ctx.isObject(block)) {
      throw new Error(`cross "${name}" holdout[${i}] must be a block`);
    }
    const conceptsRaw = block["concept"];
    const conceptList = Array.isArray(conceptsRaw)
      ? conceptsRaw
      : conceptsRaw !== undefined
        ? [conceptsRaw]
        : [];
    if (conceptList.length === 0) {
      throw new Error(
        `cross "${name}" holdout[${i}] must declare one or more \`concept { ... }\` blocks`,
      );
    }
    const concepts = conceptList.map((c, ci) => {
      if (!ctx.isObject(c)) {
        throw new Error(
          `cross "${name}" holdout[${i}].concept[${ci}] must be an object`,
        );
      }
      const map: Record<string, ChoiceValue> = {};
      for (const [attrName, value] of Object.entries(c)) {
        map[attrName] = ctx.stripInterp(value) as string | number | boolean;
      }
      return map;
    });
    out.push({ concepts });
  }
  return out;
}

function readAlternativeSpecific(
  name: string,
  body: Record<string, unknown>,
  ctx: HclMapContext,
): CrossAlternativeSpecific | undefined {
  const raw = unwrapSingletonBlock(body["alternativeSpecific"]);
  if (raw === undefined) return undefined;
  if (!ctx.isObject(raw)) {
    throw new Error(
      `cross "${name}" alternativeSpecific must be a block containing \`rule\` blocks`,
    );
  }
  const rulesRaw = raw["rule"];
  const ruleList = Array.isArray(rulesRaw)
    ? rulesRaw
    : rulesRaw !== undefined
      ? [rulesRaw]
      : [];
  if (ruleList.length === 0) {
    throw new Error(
      `cross "${name}" alternativeSpecific must declare one or more \`rule { ... }\` blocks`,
    );
  }
  const rules = ruleList.map((rule, ri) => {
    if (!ctx.isObject(rule)) {
      throw new Error(
        `cross "${name}" alternativeSpecific.rule[${ri}] must be an object`,
      );
    }
    const primary = ctx.stripInterp(rule["primary"]) as string | undefined;
    if (!primary) {
      throw new Error(
        `cross "${name}" alternativeSpecific.rule[${ri}].primary is required`,
      );
    }
    const showWhenRaw = rule["showWhen"];
    if (!ctx.isObject(showWhenRaw)) {
      throw new Error(
        `cross "${name}" alternativeSpecific.rule[${ri}].showWhen must be a map of level value → attribute name list`,
      );
    }
    const showWhen: Record<string, Identifier[]> = {};
    for (const [levelKey, namesRaw] of Object.entries(showWhenRaw)) {
      if (!Array.isArray(namesRaw)) {
        throw new Error(
          `cross "${name}" alternativeSpecific.rule[${ri}].showWhen["${levelKey}"] must be an array of attribute names`,
        );
      }
      showWhen[String(levelKey)] = namesRaw.map((n, ni) => {
        const s = ctx.stripInterp(n) as string | undefined;
        if (!s) {
          throw new Error(
            `cross "${name}" alternativeSpecific.rule[${ri}].showWhen["${levelKey}"][${ni}] must be a non-empty attribute name`,
          );
        }
        return s;
      });
    }
    return { primary, showWhen };
  });
  return { rules };
}

/** hcl2json often wraps a single unlabeled block as a one-element array. */
function unwrapSingletonBlock(raw: unknown): unknown {
  if (raw === undefined) return undefined;
  if (Array.isArray(raw)) {
    if (raw.length === 0) return undefined;
    return raw[0];
  }
  return raw;
}
