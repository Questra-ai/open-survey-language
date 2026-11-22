/**
 * Resource registry barrel.
 *
 * To find a resource kind: open the per-kind file (e.g. `radio.ts`,
 * `var.ts`). Each file owns the schema, TS type, HCL mapping, and
 * verifier rule for its kind.
 *
 * To add a new kind: create `<my-kind>.ts` exporting `<myKind>Kind: ResourceKindSpec<...>`,
 * then add it to the imports + `RESOURCE_KINDS` array below.
 */
import { z } from "zod";
import type { Identifier } from "../shared/identifier.ts";
import {
  getSurveyName as getSurveyNameFromProgram,
  normalizeSurveyName,
  setSurveyName as setSurveyNameInProgram,
} from "../survey-name.ts";

import { registerForEachBodyResolver } from "./for-each.ts";
import { registerGroupBodyResolver } from "./group.ts";
import { RESOURCE_MANIFEST } from "./manifest.ts";
export { SKIP_TARGET_KINDS, isValidSkipTargetKind } from "./skip-targets.ts";
import type { ResourceKindSpec } from "./registry.ts";

// Re-export per-kind types so consumers can `import type { RadioResource } from '@questra-ai/osl-core/portable/types'`.
export type {
  CardSortAnswer,
  CardSortPerCategory,
  CardSortResource,
} from "./card-sort.ts";
export type { VarResource } from "./var.ts";
export type { ConjointResource } from "./conjoint.ts";
export type {
  CrossAttribute,
  CrossLevel,
  CrossProhibit,
  CrossResource,
} from "./cross.ts";
export type { ForEachResource } from "./for-each.ts";
export type { FunctionResource } from "./function.ts";
export type {
  FunctionBodyItem,
  FunctionStatement,
  FunctionParam,
} from "./function-statements.ts";
export type { GroupResource } from "./group.ts";
export type { SkipResource } from "./skip.ts";
export type { CheckboxResource } from "./checkbox.ts";
export type { MatrixResource } from "./matrix.ts";
export type { MaxdiffAnchor, MaxdiffResource } from "./maxdiff.ts";
export type { MetadataResource } from "./metadata.ts";
export type { RankResource } from "./rank.ts";
export type { DisplayResource } from "./display.ts";
export type { QuotaBucket, QuotaResource } from "./quota.ts";
export type { ParamResource } from "./param.ts";
export type { SampleItem, SampleResource } from "./sample.ts";
export type { ScalarResource } from "./scalar.ts";
export type { TableResource } from "./table.ts";
export type { RecordingSpec, RecordingResource } from "./recording.ts";
export type {
  TextHighlightMarker,
  TextHighlightResource,
  TextHighlightTokens,
} from "./text-highlight.ts";
export type { TerminateResource } from "./terminate.ts";
export type { OutcomeResource } from "./outcome.ts";

// Re-export per-kind schemas for direct zod consumption (e.g. testing).
export {
  CardSortAnswerSchema,
  CardSortPerCategorySchema,
  CardSortResourceSchema,
} from "./card-sort.ts";
export { VarResourceSchema } from "./var.ts";
export { ConjointResourceSchema } from "./conjoint.ts";
export { CrossResourceSchema } from "./cross.ts";
export { ForEachResourceSchema } from "./for-each.ts";
export { GroupResourceSchema } from "./group.ts";
export { SkipResourceSchema } from "./skip.ts";
export { CheckboxResourceSchema } from "./checkbox.ts";
export { MatrixResourceSchema } from "./matrix.ts";
export { MaxdiffResourceSchema } from "./maxdiff.ts";
export { MetadataResourceSchema } from "./metadata.ts";
export { RankResourceSchema } from "./rank.ts";
export { DisplayResourceSchema } from "./display.ts";
export { QuotaResourceSchema } from "./quota.ts";
export { ParamResourceSchema } from "./param.ts";
export { SampleResourceSchema } from "./sample.ts";
export { ScalarResourceSchema } from "./scalar.ts";
export { TableResourceSchema } from "./table.ts";
export {
  RecordingSpecSchema,
  RecordingResourceSchema,
  resolvedRecordingBounds,
  DEFAULT_RECORDING_MAX_SECONDS,
} from "./recording.ts";
export {
  TextHighlightMarkerSchema,
  TextHighlightResourceSchema,
  TextHighlightTokensSchema,
} from "./text-highlight.ts";
export { TerminateResourceSchema } from "./terminate.ts";
export { OutcomeResourceSchema } from "./outcome.ts";

// Re-export the registry primitives.
export type {
  ResourceKindSpec,
  HclMapContext,
  VerifyContext,
  Scope,
  Finding,
} from "./registry.ts";

// ---------------------------------------------------------------------------
// Discriminated union
// ---------------------------------------------------------------------------

/**
 * Input-binding resources — the family of top-level resources that present
 * something to the respondent and bind a value. They share the
 * `INPUT_FIELDS` mixin (prompt / instructions / optional / input /
 * validation / autoSet / noAnswer) plus the resource-tag mixin.
 */
export type Resource = z.infer<(typeof RESOURCE_MANIFEST)[number]["schema"]>;
export type InputResource = z.infer<
  Extract<(typeof RESOURCE_MANIFEST)[number], { inputBinding: true }>["schema"]
>;

export type Program = Resource[];

export { normalizeSurveyName };

export function getSurveyName(
  program: ReadonlyArray<Resource>,
): string | undefined {
  return getSurveyNameFromProgram(program);
}

export function setSurveyName(program: Program, name: string): Program {
  return setSurveyNameInProgram(program, name) as Program;
}

/**
 * Ordered registry. Order matches the order in which kinds appear in
 * the discriminated union below; downstream consumers (e.g. zod error
 * paths, doc generation) get a stable sequence.
 */
export const RESOURCE_KINDS =
  RESOURCE_MANIFEST as unknown as ReadonlyArray<ResourceKindSpec>;

const RESOURCE_KIND_BY_NAME: ReadonlyMap<string, ResourceKindSpec> = new Map(
  RESOURCE_KINDS.map((spec) => [spec.kind, spec] as const),
);

export function getResourceKind(kind: string): ResourceKindSpec | undefined {
  return RESOURCE_KIND_BY_NAME.get(kind);
}

// The per-kind schemas were authored as `z.object({...})` with a `kind`
// literal — exactly what `z.discriminatedUnion` wants. Through the
// registry their static types flow as `z.ZodType<R>`, which loses the
// `kind` discriminator info zod wants for selector inference, so we
// thread the array through `unknown` before handing it off.
export const ResourceSchema: z.ZodType<Resource> = z.discriminatedUnion(
  "kind",
  RESOURCE_KINDS.map((kind) => kind.schema) as unknown as Parameters<
    typeof z.discriminatedUnion
  >[1],
) as unknown as z.ZodType<Resource>;

// Wire up recursive nested-body schemas now that the union is built.
registerForEachBodyResolver(() => ResourceSchema);
registerGroupBodyResolver(() => ResourceSchema);

export const ProgramSchema: z.ZodType<Program> = z.array(ResourceSchema);

// ---------------------------------------------------------------------------
// Capability predicates — derived from the resource-kind registry so callers
// don't have to hand-maintain "which kinds are anonymous?" type sets.
// ---------------------------------------------------------------------------

const NAMED_KIND_NAMES = new Set(
  RESOURCE_KINDS.filter((k) => k.authoring === "named").map((k) => k.kind),
);

export function hasName(r: Resource): r is Resource & { name: Identifier } {
  return NAMED_KIND_NAMES.has(r.kind);
}

/** Whether a resource participates in shared input binding validation. */
export function isInputResource(r: Resource): r is InputResource {
  return RESOURCE_KIND_BY_NAME.get(r.kind)?.inputBinding === true;
}

/** Whether `<r.name>.presented` is a meaningful runtime reference. */
export function exposesPresented(r: Pick<Resource, "kind">): boolean {
  return RESOURCE_KIND_BY_NAME.get(r.kind)?.exposes.presented ?? false;
}

/** Whether `<r.name>.value` is a meaningful runtime reference. */
export function exposesValue(r: Pick<Resource, "kind">): boolean {
  return RESOURCE_KIND_BY_NAME.get(r.kind)?.exposes.value ?? false;
}

/** Whether `<r.name>.answered` is a meaningful runtime reference. */
export function exposesAnswered(r: Pick<Resource, "kind">): boolean {
  return RESOURCE_KIND_BY_NAME.get(r.kind)?.exposes.answered ?? false;
}

export * from "./catalog.generated.ts";
