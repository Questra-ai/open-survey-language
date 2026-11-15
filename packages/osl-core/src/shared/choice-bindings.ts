/** Survey conveniences declared by the schemas that use them, not by the visitor. */
import type { FieldBindings } from "./dynamic-fields.ts";
import { choiceSourceType } from "./answer-types.ts";
import type { ChoiceSource } from "./choice-source.ts";
export const FILTER_IMPLICIT_PARAMS: ReadonlySet<string> = new Set([
  "choice",
  "c",
  "item",
]);
export const choiceSourceBindings: FieldBindings = {
  names: [...FILTER_IMPLICIT_PARAMS],
  parameter: true,
  description: "The current element of this survey choice source",
  type: (ctx) => choiceSourceType(ctx.parent as ChoiceSource, ctx),
};
export const inputChoiceBindings: FieldBindings = {
  names: [...FILTER_IMPLICIT_PARAMS],
  parameter: true,
  description: "The current element of the input's choices",
  type: (ctx) => {
    const source = (ctx.root as { choices?: ChoiceSource }).choices;
    return source ? choiceSourceType(source, ctx) : "any";
  },
};
