import type { Resource } from "./index.ts";

/**
 * Resource kinds that may appear as `goto.target`. A goto is respondent
 * navigation to the next question or instruction screen — not a jump into
 * flow-control or infrastructure resources.
 */
export const GOTO_TARGET_KINDS: ReadonlySet<Resource["kind"]> = new Set([
  "scalar",
  "oneOf",
  "manyOf",
  "orderOf",
  "matrix",
  "cardSort",
  "maxdiffPick",
  "conjointPick",
  "videoResponse",
  "textHighlight",
  "present",
]);

export function isValidGotoTargetKind(kind: Resource["kind"]): boolean {
  return GOTO_TARGET_KINDS.has(kind);
}
