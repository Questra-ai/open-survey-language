/** Optional survey-layer helpers; the structural type engine has no choice primitive. */
import type { ChoiceEntriesSource } from "./choice-source.ts";
import { flattenChoices, isChoiceGroup, WRITTEN_SETTINGS } from "./choice.ts";
import { schemaValueType } from "./schema-value-type.ts";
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
    return unionType(...flattenChoices(source.choices).map(writtenEntryType));
  return elementType(ctx.expression(source.expression));
}
/** Type of one entry of a list as written: a choice or a group. */
export function choiceEntryType(
  source: ChoiceEntriesSource,
  ctx: OutputContext,
): ValueType {
  if (source.kind === "static")
    return unionType(...source.choices.map(writtenEntryType));
  return elementType(ctx.expression(source.expression));
}

/**
 * The type of one entry of a written-out list (a choice, a row, a column or a
 * group) as an expression that reads the list sees it. Each setting has its
 * written type from `WRITTEN_SETTINGS`, the definition a literal entry inside
 * a list expression is checked against, so a list read from an element is
 * accepted wherever the same entries could be written out.
 */
export function writtenEntryType(entry: object): ValueType {
  const fields: Record<string, ValueType> = {};
  for (const [key, item] of Object.entries(entry)) {
    const setting = Object.hasOwn(WRITTEN_SETTINGS, key)
      ? WRITTEN_SETTINGS[key]
      : undefined;
    fields[key] = setting
      ? schemaValueType(setting)
      : key === "choices" &&
          isChoiceGroup(entry as { key: string; choices: object[] }) &&
          Array.isArray(item)
        ? {
            type: "array",
            items: unionType(...(item as object[]).map(writtenEntryType)),
          }
        : valueTypeOf(item);
  }
  return { type: "object", fields };
}
