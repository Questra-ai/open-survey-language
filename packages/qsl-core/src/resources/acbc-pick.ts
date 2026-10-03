/**
 * `acbcPick` — schema-only Adaptive Choice-Based Conjoint draft.
 *
 * This module is unregistered and has no HCL mapper or verifier. It is not
 * one of the 29 supported resource kinds. Adaptive per-session design is
 * distinct from the static `cross` + `conjointPick` contract; do not expose
 * this draft merely by adding it to the registry.
 *
 * Future implementation needs approved semantics and input/output coverage.
 * Follow docs/adding-resources.md for the current registration recipe instead
 * of maintaining a second schema list or editor-specific kind switches here.
 */
import { z } from "zod";
import { ChoiceValueSchema, type ChoiceValue } from "../shared/choice.ts";
import { ContentSchema, type Content } from "../shared/content.ts";
import { type Identifier, IdentifierSchema } from "../shared/identifier.ts";
import { INPUT_FIELDS, type InputFields } from "../shared/input-fields.ts";
import {
  RESOURCE_TAG_FIELDS,
  type ResourceTags,
} from "../shared/resource-tags.ts";

/**
 * One level option on an ACBC attribute. Identical shape to a
 * `cross` level for now; if ACBC needs per-level pricing or
 * unacceptable-by-default flags, extend here.
 */
export const AcbcPickLevelSchema = z.object({
  value: ChoiceValueSchema,
  label: ContentSchema.optional(),
});
export type AcbcPickLevel = {
  value: ChoiceValue;
  label?: Content;
};

/**
 * One attribute on an ACBC design. Distinguished from `CrossAttribute`
 * because ACBC owns its own attribute spec rather than referencing an
 * upstream `cross` resource — the runtime needs the levels in order to
 * generate per-respondent BYO / screener / tournament tasks adaptively.
 */
export const AcbcPickAttributeSchema = z.object({
  name: IdentifierSchema,
  label: ContentSchema.optional(),
  levels: z.array(AcbcPickLevelSchema).min(2),
});
export type AcbcPickAttribute = {
  name: Identifier;
  label?: Content;
  levels: AcbcPickLevel[];
};

export const AcbcPickResourceSchema = z.object({
  kind: z.literal("acbcPick"),
  name: IdentifierSchema,
  attributes: z.array(AcbcPickAttributeSchema).min(2),
  /**
   * Whether to include the Build-Your-Own phase. Defaults to true. Set
   * `false` to skip BYO and seed the screener from a uniform-random
   * starting point (rare).
   */
  buildYourOwn: z.boolean().optional(),
  /** Number of screener tasks (typically 15-25). */
  screenerTasks: z.number().int().min(1).optional(),
  /** Number of choice-tournament tasks (typically 6-12). */
  choiceTasks: z.number().int().min(1).optional(),
  includeNoneOption: z.boolean().optional(),
  noneLabel: ContentSchema.optional(),
  ...INPUT_FIELDS,
  ...RESOURCE_TAG_FIELDS,
});

export type AcbcPickResource = {
  kind: "acbcPick";
  name: Identifier;
  attributes: AcbcPickAttribute[];
  buildYourOwn?: boolean;
  screenerTasks?: number;
  choiceTasks?: number;
  includeNoneOption?: boolean;
  noneLabel?: Content;
} & InputFields &
  ResourceTags;

// NOTE: No `acbcPickKind: ResourceKindSpec<AcbcPickResource>` export.
// This is a deliberate omission — see the file-level JSDoc for rationale
// and the "When wiring" checklist for what to add when integrating.
