/**
 * `acbcPick` — Adaptive Choice-Based Conjoint input ask.
 *
 * STATUS: SCHEMA-ONLY STUB. This file intentionally does NOT export an
 * `acbcPickKind: ResourceKindSpec<...>`. Nothing imports it. The kind is
 * not registered in `RESOURCE_KINDS`, the `Resource` / `InputResource`
 * unions, the `ResourceSchema` discriminated union, the language-services
 * completion list, the vscode snippets, the agent glossary, or the agent
 * prompt. The module compiles only as forward-compatibility insurance —
 * the Zod schemas and TS types live here so future contributors don't
 * have to reverse-engineer the design when wiring it up.
 *
 * --- Why ACBC is its own resource ---
 *
 * Standard Choice-Based Conjoint (CBC) is "pre-computed": before the
 * survey runs, you generate a fixed design (12 tasks of 3 profiles each,
 * balanced across attribute levels), then every respondent walks through
 * that design. The IR captures that with `cross` (pre-computed design) +
 * `conjointPick` (the per-task input ask).
 *
 * ACBC is "adaptive within the session". It typically has four phases
 * that each consume the respondent's prior answers to compose the next:
 *
 *   1. Build-Your-Own (BYO) — respondent picks their preferred level
 *      for each attribute, defining their "ideal product."
 *   2. Screener — respondent sees ~15-25 near-ideal profiles
 *      (generated from BYO answers) and marks each as a possibility or
 *      not. They can flag "must-haves" and "unacceptables" that prune
 *      the profile space further.
 *   3. Choice Tournament — only the surviving profiles compete head-to-
 *      head in CBC-style tasks (typically 6-12 tasks of 2-4 profiles).
 *   4. Calibration — final price-point or willingness-to-pay questions
 *      on the winners.
 *
 * The screener and tournament profiles are generated mid-survey based on
 * the respondent's own prior answers, so there is no static design array
 * to hand to a `forEach`. That asymmetry is why ACBC can't reuse the
 * `cross` + `conjointPick` shape — the runtime has to own per-respondent
 * task generation.
 *
 * --- Why it's stubbed ---
 *
 * No current goldens use ACBC, and only Sawtooth-driven platforms host
 * it natively (Qualtrics' Conjoint Project is CBC-only; Decipher,
 * ConfirmIt, and Alchemer all delegate to Sawtooth or hand-build).
 * Exposing `acbcPick` to the agent before we have a concrete customer
 * ask risks introducing noise that degrades agent efficacy on the
 * use cases we actually care about today.
 *
 * --- When wiring (checklist for future contributors) ---
 *
 *   1. Add `acbcPickKind: ResourceKindSpec<AcbcPickResource>` to the
 *      bottom of THIS file, mirroring `maxdiffPickKind` /
 *      `conjointPickKind`. Implement `fromHcl` and `verify`.
 *   2. In `resources/index.ts`:
 *      a. Import and re-export `acbcPickKind` and the type.
 *      b. Add to `RESOURCE_KINDS` array.
 *      c. Add to `ResourceSchema` discriminated union.
 *      d. Add to `InputResource` union.
 *      e. Add `case 'acbcPick':` to `isInputResource()`.
 *   3. In `expressions/members.ts`: add `preferences` and `utilities`
 *      members (`appliesToKind: (k) => k === 'acbcPick'`).
 *   4. In `language-services/src/index.ts`: add an `'acbcPick'` case
 *      with the attribute completion list.
 *   5. In `vscode/snippets/questra-hcl.code-snippets`: add an
 *      `acbcPick` snippet.
 *   6. In `agent/src/glossary.md`: add an `acbcPick` section.
 *   7. In `agent/src/prompt.ts`: add an `acbcPick` few-shot if useful.
 *   8. Add parse-hcl + verifier test coverage.
 *
 * Decide at wiring time whether the Sawtooth handoff lives inside the
 * adapter layer (preferred) or in a separate workflow.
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
