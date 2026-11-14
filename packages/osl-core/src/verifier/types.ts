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
   * Severity used for undeclared expression identifiers. The language server
   * uses `low` so missing symbols surface as errors; eval triage keeps the
   * historic `medium` confidence level.
   */
  undeclaredIdentifierLevel?: Exclude<ConfidenceLevel, "high">;
  /** Questionnaire conversion uses `low` to retry array/scalar comparisons. */
  arrayBindingScalarComparisonLevel?: Exclude<ConfidenceLevel, "high">;
  /**
   * Treat pending media sources (`source.kind === 'pending'`) as `low`
   * findings. Off by default — pending is a valid authoring state, the
   * agent / language services / adapters all run with this off. The
   * platform-services push step opts in to gate transports that
   * require resolved bytes.
   */
  strictPending?: boolean;
  /**
   * Translation files to combine with the program's inline translations
   * when checking for missing, orphaned and mismatched translations.
   */
  translations?: ReadonlyArray<import("../translations.ts").TranslationFile>;
};
