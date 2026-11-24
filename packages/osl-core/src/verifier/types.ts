/**
 * Verifier public output types.
 *
 * Internal types (`Scope`, `Finding`, `VerifyContext`) are re-exported
 * from `../resources/registry.ts` since per-kind rules use them.
 */
export type ConfidenceLevel = "high" | "medium" | "low";

export type NodeConfidence = {
  path: string;
  level: ConfidenceLevel;
  reasons: string[];
  /** The diagnostic code, when more specific than the level. */
  code?: string;
  /** Other resources responsible for findings at this path. */
  relatedPaths?: string[];
};

export type VerifierResult = {
  totalNodes: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  triage: NodeConfidence[];
};

export type VerifyOptions = {
  /**
   * Severity of an undeclared expression identifier. Defaults to `medium`;
   * the language service, and so the CLI and both editors, use `low`.
   */
  undeclaredIdentifierLevel?: Exclude<ConfidenceLevel, "high">;
  /**
   * Severity of comparing a list answer with a single value
   * (`Q1.value == 3` on a `checkbox`). Defaults to `medium`.
   */
  arrayBindingScalarComparisonLevel?: Exclude<ConfidenceLevel, "high">;
  /**
   * Translation files to check for missing, orphaned and mismatched
   * translations.
   */
  translations?: ReadonlyArray<import("../translations.ts").TranslationFile>;
};
