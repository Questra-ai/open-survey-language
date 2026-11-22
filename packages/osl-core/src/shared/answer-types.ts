/** Optional survey-layer helpers; the structural type engine has no choice primitive. */
import type { ChoiceEntriesSource } from "./choice-source.ts";
import { flattenChoices } from "./choice.ts";
import type { OutputContext } from "../expressions/resource-types.ts";
import {
  arrayType,
  elementType,
  memberType,
  unionType,
  unanswered,
  valueTypeOf,
  type ValueType,
} from "../expressions/value-types.ts";
export function scalarType(flavor: string): ValueType {
  return flavor === "number" ||
    flavor === "integer" ||
    flavor === "boolean" ||
    flavor === "null"
    ? flavor
    : "string";
}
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
export function choiceOutput(
  source: ChoiceEntriesSource,
  multi: boolean,
  member: string,
  ctx: OutputContext,
): ValueType | undefined {
  const choice = choiceSourceType(source, ctx);
  if (member === "value")
    return unanswered(
      multi
        ? arrayType(memberType(choice, "value"))
        : memberType(choice, "value"),
    );
  if (member === "selected")
    return multi ? arrayType(choice) : unanswered(choice);
  return undefined;
}
