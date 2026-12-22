import type { Resource } from "./index.ts";

/**
 * Resource kinds that may appear as `skip.to`. A skip is respondent
 * navigation to a later question, instruction screen or page — not a jump
 * into flow-control or infrastructure resources. A skip to a page lands on
 * that page.
 */
export const SKIP_TARGET_KINDS: ReadonlySet<Resource["kind"]> = new Set([
  "text",
  "number",
  "date",
  "time",
  "textList",
  "numberList",
  "radio",
  "checkbox",
  "rank",
  "radioGrid",
  "checkboxGrid",
  "numberGrid",
  "textGrid",
  "maxdiff",
  "conjoint",
  "recording",
  "textHighlight",
  "aiFollowUp",
  "custom",
  "display",
  "page",
]);

export function isValidSkipTargetKind(kind: Resource["kind"]): boolean {
  return SKIP_TARGET_KINDS.has(kind);
}
