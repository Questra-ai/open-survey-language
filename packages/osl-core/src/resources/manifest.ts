import { pageKind } from "./page.ts";
/** Explicit ordered registration. Derived unions preserve each schema type. */
import { cardSortKind, type CardSortResource } from "./card-sort.ts";
import { choiceListKind, type ChoiceListResource } from "./choice-list.ts";
import { computeKind, type ComputeResource } from "./compute.ts";
import {
  conjointPickKind,
  type ConjointPickResource,
} from "./conjoint-pick.ts";
import { crossKind, type CrossResource } from "./cross.ts";
import {
  forEachKind,
  registerForEachBodyResolver,
  type ForEachResource,
} from "./for-each.ts";
import { functionKind, type FunctionResource } from "./function.ts";
import {
  groupKind,
  registerGroupBodyResolver,
  type GroupResource,
} from "./group.ts";
import { gotoKind, type GotoResource } from "./goto.ts";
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

export const RESOURCE_MANIFEST = [
  pageKind,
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
] as const;
