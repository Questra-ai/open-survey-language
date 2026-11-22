/** Schema-linked contracts: metadata never enters serialized OSL or JSON Schema. */
import { z } from "zod";
import type { ValueType } from "../expressions/value-types.ts";

export type DynamicTypeContext = {
  root: unknown;
  parent: unknown;
  path: string;
  resource(name: string): unknown;
  expression(source: string): ValueType;
  output(member: string): ValueType;
};
export type FieldBindings = {
  names: readonly string[];
  type: ValueType | ((context: DynamicTypeContext) => ValueType);
  /** Also use this type for an explicitly named arrow parameter. */
  parameter?: true;
  description?: string;
};
export type DynamicFieldContract =
  | { kind: "reference"; targetKind: string; relation: "membership" }
  | { kind: "content"; scope: "resource" }
  /** Plain human-readable text: translatable, never piped or evaluated. */
  | { kind: "text" }
  /**
   * A highlight passage: content whose `[phrase](#key)` links are the units a
   * respondent marks. Piped and translated like content; a translation keeps
   * the same unit keys.
   */
  | { kind: "highlight"; scope: "resource" }
  | {
      kind: "expression";
      expected: ValueType | "resourceValue";
      scope: "resource";
      bindings?: FieldBindings;
      resultSchema?: z.ZodType;
    }
  | { kind: "specialized"; hook: string; reason: string };

// Opaque envelope avoids Zod input/output metadata substitution through Zod instances.
const contracts = z.registry<{ contract: unknown }>();

/** Annotate a leaf or a specialized subtree without changing its schema identity. */
export function dynamicField<T extends z.ZodType>(
  schema: T,
  contract: DynamicFieldContract,
): T {
  if (contracts.has(schema))
    throw new Error(
      "A schema already has a dynamic contract; clone it to specialize it",
    );
  contracts.add(schema, { contract: Object.freeze({ ...contract }) });
  return schema;
}

export type DynamicFieldSite = {
  path: string;
  contract: DynamicFieldContract;
  schema: z.ZodType;
  parent?: unknown;
};

// Keep Zod traversal in one place. Wrappers preserve the annotated inner schema.
// The walker intentionally does not interpret arbitrary strings as expressions.
type SchemaDefinition = {
  type: string;
  innerType?: z.ZodType;
  shape?: Record<string, z.ZodType>;
  element?: z.ZodType;
  options?: z.ZodType[];
  getter?: () => z.ZodType;
  valueType?: z.ZodType;
  left?: z.ZodType;
  right?: z.ZodType;
};

export function dynamicFieldInventory(
  schema: z.ZodType,
  boundaries: ReadonlySet<z.ZodType> = new Set(),
): DynamicFieldSite[] {
  const sites: DynamicFieldSite[] = [];
  walk(schema, "", undefined, false, new Set(), boundaries, (site) =>
    sites.push(site),
  );
  return sites;
}

/** Visit actual dynamic values, selecting the applicable normalized union branch. */
export function visitDynamicFields(
  schema: z.ZodType,
  value: unknown,
  visit: (site: DynamicFieldSite, value: unknown) => void,
  boundaries: ReadonlySet<z.ZodType> = new Set(),
): void {
  walk(schema, "", value, true, new Set(), boundaries, visit);
}

function walk(
  schema: z.ZodType,
  path: string,
  value: unknown,
  values: boolean,
  ancestors: ReadonlySet<z.ZodType>,
  boundaries: ReadonlySet<z.ZodType>,
  visit: (site: DynamicFieldSite, value: unknown) => void,
  parent?: unknown,
): void {
  if (path && boundaries.has(schema)) return;
  if (values && (value === undefined || value === null)) return;
  const contract = contracts.get(schema)?.contract as
    DynamicFieldContract | undefined;
  if (contract) {
    visit({ path, schema, contract, parent }, value);
    return;
  }
  if (!values && ancestors.has(schema)) return;
  const next = new Set(ancestors).add(schema);
  const def = schema._zod.def as unknown as SchemaDefinition;
  const descend = (child: z.ZodType, p: string, v: unknown, owner = parent) =>
    walk(child, p, v, values, next, boundaries, visit, owner);
  if (def.innerType) descend(def.innerType, path, value);
  else if (def.type === "lazy" && def.getter)
    descend(def.getter(), path, value);
  else if (def.type === "object" && def.shape) {
    const object = value as Record<string, unknown> | undefined;
    for (const [key, child] of Object.entries(def.shape))
      descend(child, path ? `${path}.${key}` : key, object?.[key], value);
  } else if (def.type === "array" && def.element) {
    if (values) {
      if (Array.isArray(value))
        value.forEach((item, i) =>
          descend(def.element!, `${path}[${i}]`, item, value),
        );
    } else descend(def.element, `${path}[*]`, undefined);
  } else if (def.type === "union" && def.options) {
    if (values) {
      const branch = def.options.find(
        (option) => option.safeParse(value).success,
      );
      if (branch) descend(branch, path, value);
    } else def.options.forEach((option) => descend(option, path, value));
  } else if (def.type === "record" && def.valueType) {
    if (values && value && typeof value === "object")
      Object.entries(value).forEach(([key, item]) =>
        descend(def.valueType!, `${path}[${JSON.stringify(key)}]`, item, value),
      );
    else if (!values) descend(def.valueType, `${path}[*]`, undefined);
  } else if (def.type === "intersection" && def.left && def.right) {
    descend(def.left, path, value);
    descend(def.right, path, value);
  }
}

/** A serializable inventory projection; callbacks and Zod instances stay internal. */
export function describeDynamicContract(
  contract: DynamicFieldContract,
): Record<string, unknown> {
  if (contract.kind !== "expression") return { ...contract };
  const { bindings, resultSchema, ...description } = contract;
  return {
    ...description,
    ...(bindings
      ? {
          bindings: {
            names: bindings.names,
            type:
              typeof bindings.type === "function" ? "dependent" : bindings.type,
            ...(bindings.parameter ? { parameter: true } : {}),
            ...(bindings.description
              ? { description: bindings.description }
              : {}),
          },
        }
      : {}),
    ...(resultSchema
      ? {
          resultSchema: z.toJSONSchema(resultSchema, {
            unrepresentable: "any",
          }),
        }
      : {}),
  };
}

/** Resolve field-local names and dependent output expectations without domain assumptions. */
export function resolveDynamicField(
  site: DynamicFieldSite,
  context: DynamicTypeContext,
) {
  const contract = site.contract;
  if (contract.kind !== "expression") return undefined;
  const bindingType = contract.bindings
    ? typeof contract.bindings.type === "function"
      ? contract.bindings.type(context)
      : contract.bindings.type
    : undefined;
  return {
    expected:
      contract.expected === "resourceValue"
        ? context.output("value")
        : contract.expected,
    locals: contract.bindings
      ? new Map(contract.bindings.names.map((name) => [name, bindingType!]))
      : undefined,
    implicitParameterType: contract.bindings?.parameter
      ? bindingType
      : undefined,
    resultSchema: contract.resultSchema,
  };
}
