import { getResourceKind } from "@qsl/core/portable";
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
  if (kind === "metadata") keys.add("name");
  if (kind === "cross") {
    keys.delete("holdouts");
  }
  if (kind === "quota") keys.delete("buckets");
  if (kind === "function") {
    keys.delete("params");
    keys.add("return");
  }
  return keys;
}
