import { z } from "zod";

/** Opaque frontend tags. Unknown tags are valid and have no OSL semantics. */
export const AnnotationTagsSchema = z.array(z.string());
export type AnnotationTags = z.infer<typeof AnnotationTagsSchema>;

/** A JSON-compatible value: string, number, boolean, null, list or object. */
export type AnnotationValue =
  | string
  | number
  | boolean
  | null
  | AnnotationValue[]
  | { [key: string]: AnnotationValue };

/** @public */
export const AnnotationValueSchema: z.ZodType<AnnotationValue> = z
  .lazy(() =>
    z.union([
      z.string(),
      z.number(),
      z.boolean(),
      z.null(),
      z.array(AnnotationValueSchema),
      z.record(z.string(), AnnotationValueSchema),
    ]),
  )
  .meta({
    id: "AnnotationValue",
    description:
      "Opaque JSON-compatible annotation value: string, number, boolean, null, list or object.",
  });

/**
 * Freeform annotations: an opaque key-value bag carried by any resource.
 * Keys are non-empty strings, namespaced by convention (`namespace/name`).
 * Values are opaque JSON-compatible data. Annotations are never expressions,
 * are never interpolated, and never change values, validation, logic or the
 * data contract. Unknown annotations are valid and preserved.
 * @public
 */
export const AnnotationsSchema = z.record(
  z.string().min(1),
  AnnotationValueSchema,
);
/** @public */
export type Annotations = z.infer<typeof AnnotationsSchema>;

/** Schema field shared by every resource kind. */
export const ANNOTATION_FIELDS = {
  annotations: AnnotationsSchema.optional(),
};

/**
 * The recommended key shape: two or more `/`-separated segments, each starting
 * with a letter or digit and continuing with letters, digits, `.`, `_` or `-`.
 * The convention is advisory: other non-empty keys remain valid.
 */
export const ANNOTATION_KEY_CONVENTION =
  /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)+$/;

/** @public */
export function isNamespacedAnnotationKey(key: string): boolean {
  return ANNOTATION_KEY_CONVENTION.test(key);
}

/** Thrown by the HCL mapping; `fragment` is the offending source text. */
export class AnnotationLiteralError extends Error {
  readonly fragment: string | undefined;
  constructor(message: string, fragment?: string) {
    super(message);
    this.fragment = fragment;
  }
}

/**
 * Decode one authored HCL string as a literal. HCL template sequences
 * (`${...}` interpolation, `%{...}` directives) are rejected rather than
 * evaluated or stored: an annotation is opaque data. The HCL escapes `$${`
 * and `%%{` yield a literal `${` and `%{`.
 */
function literalString(raw: string, where: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const two = raw.slice(i, i + 2);
    const three = raw.slice(i, i + 3);
    if (three === "$${" || three === "%%{") {
      out += three.slice(1);
      i += 2;
    } else if (two === "${" || two === "%{") {
      throw new AnnotationLiteralError(
        `${where} must be a literal: annotations are opaque, not expressions or templates. Write \`${two[0]}${two}\` for a literal \`${two}\``,
        two,
      );
    } else out += raw[i];
  }
  return out;
}

function literalValue(raw: unknown, where: string): AnnotationValue {
  if (raw === null || typeof raw === "boolean") return raw;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw))
      throw new AnnotationLiteralError(`${where} must be a finite number`);
    return raw;
  }
  if (typeof raw === "string") return literalString(raw, where);
  if (Array.isArray(raw))
    return raw.map((item, i) => literalValue(item, `${where}[${i}]`));
  if (typeof raw === "object") return literalObject(raw as object, where);
  throw new AnnotationLiteralError(
    `${where} must be a JSON-compatible literal`,
  );
}

function literalObject(
  raw: object,
  where: string,
): { [key: string]: AnnotationValue } {
  const out: { [key: string]: AnnotationValue } = {};
  // Keys are emitted in code-unit order so compiled output is deterministic.
  for (const rawKey of Object.keys(raw).sort()) {
    const key = literalString(rawKey, `${where} key ${JSON.stringify(rawKey)}`);
    out[key] = literalValue(
      (raw as Record<string, unknown>)[rawKey],
      `${where}[${JSON.stringify(key)}]`,
    );
  }
  return out;
}

/** HCL → IR mapping for the `annotations` attribute of any resource. */
export function readAnnotations(raw: unknown): Annotations {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw))
    throw new AnnotationLiteralError(
      'annotations must be an object of keys to JSON-compatible literals, for example annotations = { "ui/component" = "mannequin" }',
    );
  const annotations = literalObject(raw, "annotations");
  if (Object.hasOwn(annotations, ""))
    throw new AnnotationLiteralError("annotations keys must not be empty");
  return annotations;
}
