export * from "./types.ts";
export * as Expressions from "./expressions.ts";
export * from "./parse-hcl.ts";
export * from "./verifier.ts";
export * from "./choice-source-expansion.ts";
export * from "./loop-source-expansion.ts";
export {
  applyLiteralOrderFrom,
  parseLiteralOrderFromValues,
  reorderChoicesByValues,
  resolveFromSelectionsOrder,
  resolveOrderFrom,
} from "./selection-order.ts";
export * from "./randomize-order.ts";
export * from "./order-hidden-resources.ts";
export * from "./serialize-hcl.ts";
export * from "./synthesize.ts";
export * from "./source.ts";
export type HclParser = (filename: string, source: string) => Promise<unknown>;

export interface Span {
  start: number;
  end: number;
}
