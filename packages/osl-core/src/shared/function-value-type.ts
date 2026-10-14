/**
 * `FunctionValueType` — recursive value types for `function` params,
 * `returns`, and `local.type`. Distinct from survey `DataType` (answer
 * shapes). Arrays nest via required `items` (supports `number[][]`, etc.).
 *
 * HCL sugar: a bare string is a scalar / `void` / `any`. Arrays always
 * use `{ type = "array", items = <FunctionValueType> }`.
 */
import { z } from "zod";

export const FUNCTION_VALUE_SCALARS = [
  "string",
  "number",
  "integer",
  "boolean",
  "null",
  "any",
  "void",
] as const;

export type FunctionValueScalar = (typeof FUNCTION_VALUE_SCALARS)[number];

export type FunctionValueType =
  FunctionValueScalar | { type: "array"; items: FunctionValueType };

const FunctionValueScalarSchema = z.enum(FUNCTION_VALUE_SCALARS);

export const FunctionValueTypeSchema: z.ZodType<FunctionValueType> = z.lazy(
  () =>
    z.union([
      FunctionValueScalarSchema,
      z.object({
        type: z.literal("array"),
        items: FunctionValueTypeSchema,
      }),
    ]),
);

export function isFunctionValueScalar(
  t: FunctionValueType,
): t is FunctionValueScalar {
  return typeof t === "string";
}

export function isArrayFunctionValueType(
  t: FunctionValueType,
): t is { type: "array"; items: FunctionValueType } {
  return typeof t === "object" && t.type === "array";
}

/**
 * Parse a FunctionValueType from an HCL attribute / object. Rejects bare
 * `"array"` (items required).
 */
export function parseFunctionValueType(
  raw: unknown,
  path: string,
  opts: { allowVoid?: boolean } = {},
): FunctionValueType {
  const allowVoid = opts.allowVoid ?? false;
  if (typeof raw === "string") {
    if (raw === "array") {
      throw new Error(
        `${path} cannot be the bare string "array"; use { type = "array", items = <type> }`,
      );
    }
    if (raw === "void" && !allowVoid) {
      throw new Error(`${path} cannot be "void" here`);
    }
    if ((FUNCTION_VALUE_SCALARS as readonly string[]).includes(raw)) {
      return raw as FunctionValueScalar;
    }
    throw new Error(
      `${path} must be a FunctionValueType scalar or { type = "array", items = … }; got "${raw}"`,
    );
  }
  if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    const kind = obj["type"];
    if (kind !== "array") {
      throw new Error(
        `${path} object form must set type = "array" (got ${JSON.stringify(kind)})`,
      );
    }
    if (obj["items"] === undefined) {
      throw new Error(`${path} with type = "array" requires items`);
    }
    return {
      type: "array",
      items: parseFunctionValueType(obj["items"], `${path}.items`, {
        allowVoid: false,
      }),
    };
  }
  throw new Error(
    `${path} must be a FunctionValueType (string or { type = "array", items = … })`,
  );
}

/** Structural assignability for verifier call-site / return checks. */
export function functionValueTypeAssignable(
  actual: FunctionValueType,
  expected: FunctionValueType,
): boolean {
  if (expected === "any" || actual === "any") return true;
  if (expected === "void") return actual === "void";
  if (actual === "void") return false;
  if (expected === "number" && actual === "integer") return true;
  if (typeof expected === "string" && typeof actual === "string") {
    return actual === expected;
  }
  if (isArrayFunctionValueType(expected) && isArrayFunctionValueType(actual)) {
    return functionValueTypeAssignable(actual.items, expected.items);
  }
  return false;
}

export function formatFunctionValueType(t: FunctionValueType): string {
  if (typeof t === "string") return t;
  return `array<${formatFunctionValueType(t.items)}>`;
}
