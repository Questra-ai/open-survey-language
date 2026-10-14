/**
 * Generic helpers used across the HCL parser.
 */

export function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function toNumber(
  v: unknown,
  stripInterp: (raw: unknown) => unknown,
): number | undefined {
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    const stripped = stripInterp(v);
    if (typeof stripped === "number") return stripped;
    const n = Number(stripped);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}
