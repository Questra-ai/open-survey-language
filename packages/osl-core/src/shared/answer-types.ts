/** Optional survey-layer helpers; the structural type engine has no choice primitive. */
import type { ChoiceEntriesSource } from "./choice-source.ts";
import { flattenChoices } from "./choice.ts";
import type { OutputContext } from "../expressions/resource-types.ts";
import {
  elementType,
  unionType,
  valueTypeOf,
  type ValueType,
} from "../expressions/value-types.ts";
/** Type of one choice of a list; a literal list's groups are opened. */
export function choiceSourceType(
  source: ChoiceEntriesSource,
  ctx: OutputContext,
): ValueType {
  if (source.kind === "static")
    return unionType(...flattenChoices(source.choices).map(valueTypeOf));
  return elementType(ctx.expression(source.expression));
}
/** Type of one entry of a list as written: a choice or a group. */
export function choiceEntryType(
  source: ChoiceEntriesSource,
  ctx: OutputContext,
): ValueType {
  if (source.kind === "static")
    return unionType(...source.choices.map(valueTypeOf));
  return elementType(ctx.expression(source.expression));
}
