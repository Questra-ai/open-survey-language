/** Project ordinary Zod schemas into conservative structural expression types. */
import { z } from "zod";
import {
  arrayType,
  unionType,
  valueTypeOf,
  type ValueType,
} from "../expressions/value-types.ts";
export function schemaValueType(
  schema: z.ZodType,
  ancestors: ReadonlySet<z.ZodType> = new Set(),
): ValueType {
  if (ancestors.has(schema)) return "any";
  const next = new Set(ancestors).add(schema);
  const type = (child: z.ZodType) => schemaValueType(child, next);
  const def = schema._zod.def as unknown as {
    type: string;
    innerType?: z.ZodType;
    element?: z.ZodType;
    shape?: Record<string, z.ZodType>;
    options?: z.ZodType[];
    getter?: () => z.ZodType;
    valueType?: z.ZodType;
    values?: unknown[];
    entries?: Record<string, unknown>;
    catchall?: z.ZodType;
  };
  if (def.type === "nullable" && def.innerType)
    return unionType(type(def.innerType), "null");
  if (def.innerType) return type(def.innerType);
  if (def.type === "lazy" && def.getter) return type(def.getter());
  if (def.type === "string" || def.type === "boolean" || def.type === "null")
    return def.type;
  if (def.type === "number")
    return (schema as z.ZodNumber).isInt ? "integer" : "number";
  if (def.type === "literal")
    return unionType(...(def.values ?? []).map(valueTypeOf));
  if (def.type === "enum")
    return unionType(...Object.values(def.entries ?? {}).map(valueTypeOf));
  if (def.type === "array" && def.element) return arrayType(type(def.element));
  if (def.type === "record" && def.valueType)
    return { type: "record", values: type(def.valueType) };
  if (def.type === "union" && def.options)
    return unionType(...def.options.map(type));
  if (def.type === "object" && def.shape)
    return {
      type: "object",
      fields: Object.fromEntries(
        Object.entries(def.shape).map(([key, child]) => [key, type(child)]),
      ),
      optional: Object.entries(def.shape)
        .filter(([, child]) => child.isOptional())
        .map(([key]) => key),
    };
  return "any";
}
