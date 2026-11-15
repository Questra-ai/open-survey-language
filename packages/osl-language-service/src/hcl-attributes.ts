import { getResourceKind } from "@questra-ai/osl-core/portable";
/** Schema-driven attributes plus the few differences in the HCL surface. */
export function hclAttributesForKind(kind: string): ReadonlySet<string> {
  const visit = (schema: unknown): string[] => {
    const s = schema as
      | {
          shape?: Record<string, unknown>;
          options?: unknown[];
          _def?: { getter?: () => unknown };
        }
      | undefined;
    if (s?.shape) return Object.keys(s.shape);
    if (s?.options) return s.options.flatMap(visit);
    if (s?._def?.getter) return visit(s._def.getter());
    return [];
  };
  const keys = new Set(
    visit(getResourceKind(kind)?.schema).filter(
      (k) => k !== "kind" && k !== "name" && k !== "body",
    ),
  );
  const overrides = getResourceKind(kind)?.hclAttributes;
  for (const key of overrides?.omit ?? []) keys.delete(key);
  for (const key of overrides?.add ?? []) keys.add(key);
  return keys;
}
