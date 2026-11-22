import { pageKind } from "./page.ts";
/** Explicit ordered registration. Derived unions preserve each schema type. */
import { cardSortKind, type CardSortResource } from "./card-sort.ts";
import { choiceListKind, type ChoiceListResource } from "./choice-list.ts";
import { varKind, type VarResource } from "./var.ts";
import { conjointKind, type ConjointResource } from "./conjoint.ts";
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
import { skipKind, type SkipResource } from "./skip.ts";
import { checkboxKind, type CheckboxResource } from "./checkbox.ts";
import { matrixKind, type MatrixResource } from "./matrix.ts";
import { maxdiffKind, type MaxdiffResource } from "./maxdiff.ts";
import { metadataKind, type MetadataResource } from "./metadata.ts";
import { radioKind, type RadioResource } from "./radio.ts";
import { rankKind, type RankResource } from "./rank.ts";
import { displayKind, type DisplayResource } from "./display.ts";
import { quotaKind, type QuotaResource } from "./quota.ts";
import { paramKind, type ParamResource } from "./param.ts";
import { sampleKind, type SampleResource } from "./sample.ts";
import { scalarKind, type ScalarResource } from "./scalar.ts";
import { tableKind, type TableResource } from "./table.ts";
import { recordingKind, type RecordingResource } from "./recording.ts";
import {
  textHighlightKind,
  type TextHighlightResource,
} from "./text-highlight.ts";
import { terminateKind, type TerminateResource } from "./terminate.ts";
import { outcomeKind, type OutcomeResource } from "./outcome.ts";

export const RESOURCE_MANIFEST = [
  pageKind,
  metadataKind,
  scalarKind,
  recordingKind,
  radioKind,
  checkboxKind,
  rankKind,
  matrixKind,
  cardSortKind,
  maxdiffKind,
  conjointKind,
  textHighlightKind,
  displayKind,
  paramKind,
  varKind,
  functionKind,
  terminateKind,
  outcomeKind,
  choiceListKind,
  tableKind,
  skipKind,
  quotaKind,
  sampleKind,
  crossKind,
  forEachKind,
  groupKind,
] as const;
