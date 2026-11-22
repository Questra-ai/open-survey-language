import { pageKind } from "./page.ts";
/** Explicit ordered registration. Derived unions preserve each schema type. */
import { choiceListKind, type ChoiceListResource } from "./choice-list.ts";
import { varKind, type VarResource } from "./var.ts";
import { conjointKind, type ConjointResource } from "./conjoint.ts";
import { crossKind, type CrossResource } from "./cross.ts";
import {
  forEachKind,
  registerForEachBodyResolver,
  type ForEachResource,
} from "./for-each.ts";
import {
  groupKind,
  registerGroupBodyResolver,
  type GroupResource,
} from "./group.ts";
import { skipKind, type SkipResource } from "./skip.ts";
import { checkboxKind, type CheckboxResource } from "./checkbox.ts";
import { radioGridKind, type RadioGridResource } from "./radio-grid.ts";
import {
  checkboxGridKind,
  type CheckboxGridResource,
} from "./checkbox-grid.ts";
import { numberGridKind, type NumberGridResource } from "./number-grid.ts";
import { textGridKind, type TextGridResource } from "./text-grid.ts";
import { maxdiffKind, type MaxdiffResource } from "./maxdiff.ts";
import { metadataKind, type MetadataResource } from "./metadata.ts";
import { radioKind, type RadioResource } from "./radio.ts";
import { rankKind, type RankResource } from "./rank.ts";
import { displayKind, type DisplayResource } from "./display.ts";
import { quotaKind, type QuotaResource } from "./quota.ts";
import { paramKind, type ParamResource } from "./param.ts";
import { sampleKind, type SampleResource } from "./sample.ts";
import { textKind, type TextResource } from "./text.ts";
import { numberKind, type NumberResource } from "./number.ts";
import { dateKind, type DateResource } from "./date.ts";
import { timeKind, type TimeResource } from "./time.ts";
import { textListKind, type TextListResource } from "./text-list.ts";
import { numberListKind, type NumberListResource } from "./number-list.ts";
import { tableKind, type TableResource } from "./table.ts";
import { recordingKind, type RecordingResource } from "./recording.ts";
import {
  textHighlightKind,
  type TextHighlightResource,
} from "./text-highlight.ts";
import { terminateKind, type TerminateResource } from "./terminate.ts";
import { outcomeKind, type OutcomeResource } from "./outcome.ts";
import { customKind, type CustomResource } from "./custom.ts";

export const RESOURCE_MANIFEST = [
  pageKind,
  metadataKind,
  textKind,
  numberKind,
  dateKind,
  timeKind,
  textListKind,
  numberListKind,
  recordingKind,
  radioKind,
  checkboxKind,
  rankKind,
  radioGridKind,
  checkboxGridKind,
  numberGridKind,
  textGridKind,
  maxdiffKind,
  conjointKind,
  textHighlightKind,
  displayKind,
  paramKind,
  varKind,
  terminateKind,
  outcomeKind,
  choiceListKind,
  tableKind,
  customKind,
  skipKind,
  quotaKind,
  sampleKind,
  crossKind,
  forEachKind,
  groupKind,
] as const;
