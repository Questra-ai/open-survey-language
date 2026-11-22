import type { Resource } from "./index.ts";

/**
 * Resource kinds that may appear as `skip.to`. A skip is respondent
 * navigation to the next question or instruction screen — not a jump into
 * flow-control or infrastructure resources.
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
  "custom",
  "display",
]);

export function isValidSkipTargetKind(kind: Resource["kind"]): boolean {
  return SKIP_TARGET_KINDS.has(kind);
}
