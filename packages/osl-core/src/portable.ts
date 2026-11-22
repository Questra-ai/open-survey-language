export * from "./types.ts";
export * as Expressions from "./expressions.ts";
export * from "./parse-hcl.ts";
export * from "./verifier.ts";
export * from "./choice-source-expansion.ts";
export * from "./choice-literals.ts";
export * from "./loop-source-expansion.ts";
export {
  applyLiteralOrderFrom,
  parseLiteralOrderFromValues,
  reorderChoicesByValues,
  resolveOrderFrom,
} from "./selection-order.ts";
export * from "./randomize-order.ts";
export * from "./order-hidden-resources.ts";
export * from "./serialize-hcl.ts";
export * from "./synthesize.ts";
export * from "./source.ts";
export * from "./translations.ts";
export * from "./file-references.ts";
export type HclParser = (filename: string, source: string) => Promise<unknown>;

export interface Span {
  start: number;
  end: number;
}

export * from "./resources/scopes.ts";
export * from "./expressions/value-types.ts";
export * from "./expressions/type-environment.ts";
export * from "./shared/dynamic-fields.ts";

export * from "./shared/schema-value-type.ts";

export * from "./shared/expression-result.ts";

export { sourceRangeForProgramPath } from "./parse-hcl/source-path.ts";

export * from "./resources/definition.ts";

export * from "./resources/catalog.generated.ts";

export * from "./resources/references.ts";
