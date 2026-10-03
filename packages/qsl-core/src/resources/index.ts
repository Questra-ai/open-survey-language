/**
 * Resource registry barrel.
 *
 * To find a resource kind: open the per-kind file (e.g. `one-of.ts`,
 * `compute.ts`). Each file owns the schema, TS type, HCL mapping, and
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

import { cardSortKind, type CardSortResource } from "./card-sort.ts";
import { choiceListKind, type ChoiceListResource } from "./choice-list.ts";
import { computeKind, type ComputeResource } from "./compute.ts";
import {
  conjointPickKind,
  type ConjointPickResource,
} from "./conjoint-pick.ts";
import { crossKind, type CrossResource } from "./cross.ts";
import {
  ForEachResourceSchema,
  forEachKind,
  registerForEachBodyResolver,
  type ForEachResource,
} from "./for-each.ts";
import { functionKind, type FunctionResource } from "./function.ts";
import {
  GroupResourceSchema,
  groupKind,
  registerGroupBodyResolver,
  type GroupResource,
} from "./group.ts";
import { gotoKind, type GotoResource } from "./goto.ts";
export { GOTO_TARGET_KINDS, isValidGotoTargetKind } from "./goto-targets.ts";
import { manyOfKind, type ManyOfResource } from "./many-of.ts";
import { matrixKind, type MatrixResource } from "./matrix.ts";
import { maxdiffPickKind, type MaxdiffPickResource } from "./maxdiff-pick.ts";
import {
  imageKind,
  videoKind,
  audioKind,
  fileKind,
  type ImageResource,
  type VideoResource,
  type AudioResource,
  type FileResource,
} from "./asset.ts";
import { metadataKind, type MetadataResource } from "./metadata.ts";
import { oneOfKind, type OneOfResource } from "./one-of.ts";
import { orderOfKind, type OrderOfResource } from "./order-of.ts";
import { presentKind, type PresentResource } from "./present.ts";
import { quotaKind, type QuotaResource } from "./quota.ts";
import { receiveKind, type ReceiveResource } from "./receive.ts";
import { sampleKind, type SampleResource } from "./sample.ts";
import { scalarKind, type ScalarResource } from "./scalar.ts";
import { tableKind, type TableResource } from "./table.ts";
import {
  videoResponseKind,
  type VideoResponseResource,
} from "./video-response.ts";
import {
  textHighlightKind,
  type TextHighlightResource,
} from "./text-highlight.ts";
import { terminateKind, type TerminateResource } from "./terminate.ts";
import {
  terminationReasonKind,
  type TerminationReasonResource,
} from "./termination-reason.ts";

import type { ResourceKindSpec } from "./registry.ts";

// Re-export per-kind types so consumers can `import type { OneOfResource } from '@qsl/core/portable/types'`.
export type {
  CardSortAnswer,
  CardSortPerCategory,
  CardSortResource,
} from "./card-sort.ts";
export type { ChoiceListResource } from "./choice-list.ts";
export type { ComputeResource } from "./compute.ts";
export type { ConjointPickResource } from "./conjoint-pick.ts";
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
export type { GotoResource } from "./goto.ts";
export type { ManyOfResource } from "./many-of.ts";
export type { MatrixResource } from "./matrix.ts";
export type { MaxdiffAnchor, MaxdiffPickResource } from "./maxdiff-pick.ts";
export type {
  AssetKind,
  AssetResource,
  AssetResourceOf,
  ImageResource,
  VideoResource,
  AudioResource,
  FileResource,
} from "./asset.ts";
export type { MetadataResource } from "./metadata.ts";

// Re-export asset program-level helpers for tooling that needs to walk the
// asset surface without going through individual resource imports.
export {
  ASSET_KINDS,
  assetKindForMime,
  getAssetResources,
  getPendingAssets,
  isAssetKind,
  isAssetResource,
} from "./asset.ts";
export type { OneOfResource } from "./one-of.ts";
export type { OrderOfResource } from "./order-of.ts";
export type { PresentResource } from "./present.ts";
export type { QuotaBucket, QuotaResource } from "./quota.ts";
export type { ReceiveResource } from "./receive.ts";
export type { SampleItem, SampleResource } from "./sample.ts";
export type { ScalarResource } from "./scalar.ts";
export type { TableResource } from "./table.ts";
export type {
  VideoRecordingSpec,
  VideoResponseResource,
} from "./video-response.ts";
export type {
  TextHighlightMarker,
  TextHighlightResource,
  TextHighlightTokens,
} from "./text-highlight.ts";
export type { TerminateResource } from "./terminate.ts";
export type { TerminationReasonResource } from "./termination-reason.ts";

// Re-export per-kind schemas for direct zod consumption (e.g. testing).
export {
  CardSortAnswerSchema,
  CardSortPerCategorySchema,
  CardSortResourceSchema,
} from "./card-sort.ts";
export { ChoiceListResourceSchema } from "./choice-list.ts";
export { ComputeResourceSchema } from "./compute.ts";
export { ConjointPickResourceSchema } from "./conjoint-pick.ts";
export {
  CROSS_DESIGN_FILE_MIME_SET,
  CROSS_DESIGN_FILE_MIME_TYPES,
  CrossResourceSchema,
} from "./cross.ts";
export { ForEachResourceSchema } from "./for-each.ts";
export { GroupResourceSchema } from "./group.ts";
export { GotoResourceSchema } from "./goto.ts";
export { ManyOfResourceSchema } from "./many-of.ts";
export { MatrixResourceSchema } from "./matrix.ts";
export { MaxdiffPickResourceSchema } from "./maxdiff-pick.ts";
export {
  ImageResourceSchema,
  VideoResourceSchema,
  AudioResourceSchema,
  FileResourceSchema,
} from "./asset.ts";
export { MetadataResourceSchema } from "./metadata.ts";
export { OneOfResourceSchema } from "./one-of.ts";
export { OrderOfResourceSchema } from "./order-of.ts";
export { PresentResourceSchema } from "./present.ts";
export { QuotaResourceSchema } from "./quota.ts";
export { ReceiveResourceSchema } from "./receive.ts";
export { SampleResourceSchema } from "./sample.ts";
export { ScalarResourceSchema } from "./scalar.ts";
export {
  TABLE_FILE_MIME_SET,
  TABLE_FILE_MIME_TYPES,
  TableResourceSchema,
} from "./table.ts";
export {
  VideoRecordingSpecSchema,
  VideoResponseResourceSchema,
  resolvedVideoRecordingBounds,
  DEFAULT_VIDEO_RESPONSE_MAX_SECONDS,
} from "./video-response.ts";
export {
  TextHighlightMarkerSchema,
  TextHighlightResourceSchema,
  TextHighlightTokensSchema,
} from "./text-highlight.ts";
export { TerminateResourceSchema } from "./terminate.ts";
export { TerminationReasonResourceSchema } from "./termination-reason.ts";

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
 * validation / autoSet / noAnswer / contested) plus the resource-tag mixin.
 */
export type InputResource =
  | ScalarResource
  | OneOfResource
  | ManyOfResource
  | OrderOfResource
  | MatrixResource
  | CardSortResource
  | MaxdiffPickResource
  | ConjointPickResource
  | VideoResponseResource
  | TextHighlightResource;

export type Resource =
  | MetadataResource
  | ImageResource
  | VideoResource
  | AudioResource
  | FileResource
  | InputResource
  | PresentResource
  | ReceiveResource
  | ComputeResource
  | FunctionResource
  | TerminateResource
  | TerminationReasonResource
  | ChoiceListResource
  | TableResource
  | GotoResource
  | QuotaResource
  | SampleResource
  | CrossResource
  | ForEachResource
  | GroupResource;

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
export const RESOURCE_KINDS: ReadonlyArray<ResourceKindSpec> = [
  metadataKind,
  imageKind,
  videoKind,
  audioKind,
  fileKind,
  scalarKind,
  videoResponseKind,
  oneOfKind,
  manyOfKind,
  orderOfKind,
  matrixKind,
  cardSortKind,
  maxdiffPickKind,
  conjointPickKind,
  textHighlightKind,
  presentKind,
  receiveKind,
  computeKind,
  functionKind,
  terminateKind,
  terminationReasonKind,
  choiceListKind,
  tableKind,
  gotoKind,
  quotaKind,
  sampleKind,
  crossKind,
  forEachKind,
  groupKind,
] as ReadonlyArray<ResourceKindSpec>;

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
  [
    metadataKind.schema,
    imageKind.schema,
    videoKind.schema,
    audioKind.schema,
    fileKind.schema,
    scalarKind.schema,
    videoResponseKind.schema,
    oneOfKind.schema,
    manyOfKind.schema,
    orderOfKind.schema,
    matrixKind.schema,
    cardSortKind.schema,
    maxdiffPickKind.schema,
    conjointPickKind.schema,
    textHighlightKind.schema,
    presentKind.schema,
    receiveKind.schema,
    computeKind.schema,
    functionKind.schema,
    terminateKind.schema,
    terminationReasonKind.schema,
    choiceListKind.schema,
    tableKind.schema,
    gotoKind.schema,
    quotaKind.schema,
    sampleKind.schema,
    crossKind.schema,
    ForEachResourceSchema,
    GroupResourceSchema,
  ] as unknown as Parameters<typeof z.discriminatedUnion>[1],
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

/**
 * Whether a resource is one of the input-binding kinds (`scalar`, `oneOf`,
 * `manyOf`, `orderOf`, `matrix`, `experiment`). Replaces the previous
 * `r.kind === 'ask'` check — those six kinds collectively own that role.
 */
export function isInputResource(r: Resource): r is InputResource {
  switch (r.kind) {
    case "scalar":
    case "oneOf":
    case "manyOf":
    case "orderOf":
    case "matrix":
    case "cardSort":
    case "maxdiffPick":
    case "conjointPick":
    case "videoResponse":
    case "textHighlight":
      return true;
    default:
      return false;
  }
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
