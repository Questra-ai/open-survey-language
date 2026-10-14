/** Optional survey-layer helpers; the structural type engine has no choice primitive. */
import type { ChoiceSource } from "./choice-source.ts";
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
export function choiceSourceType(
  source: ChoiceSource,
  ctx: OutputContext,
  seen = new Set<string>(),
): ValueType {
  if (source.kind === "static")
    return unionType(...source.choices.map(valueTypeOf));
  if (source.kind === "expression")
    return elementType(ctx.expression(source.expression));
  const name = source.kind === "fromList" ? source.listName : source.sourceName;
  if (seen.has(name)) return "any";
  seen.add(name);
  const resource = ctx.resource(name);
  if (resource && typeof resource === "object" && "choices" in resource) {
    if (Array.isArray(resource.choices))
      return unionType(...resource.choices.map(valueTypeOf));
    return choiceSourceType(resource.choices as ChoiceSource, ctx, seen);
  }
  return "any";
}
export function choiceOutput(
  source: ChoiceSource,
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
