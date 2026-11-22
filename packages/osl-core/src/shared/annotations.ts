import { z } from "zod";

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
 * Annotations: presentation data carried by any element, which a host may
 * ignore. Keys are non-empty strings, namespaced by convention
 * (`namespace/name`); the `osl/` namespace is reserved for the keys the
 * specification defines. Values are JSON-compatible data. Annotations are
 * never expressions, are never interpolated or translated, and never change
 * what OSL defines. Keys in any other namespace are valid and preserved.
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

/**
 * The namespace reserved for annotation keys the specification defines. Every
 * other namespace is open.
 * @public
 */
export const OSL_ANNOTATION_NAMESPACE = "osl";

/**
 * The annotation keys the specification defines, with the value each takes.
 * Each is presentation a host may ignore. Only the key is checked: the
 * verifier never inspects a value, so widget and mask names are documented
 * best practices rather than a closed list.
 * @public
 */
export const OSL_ANNOTATION_KEYS = {
  "osl/widget": {
    value:
      'a widget name, or an object such as `{ name = "cardSort", props = { columns = 2 } }`',
    description:
      "The control a host should use to present the element, if it has one. A host without it presents the element in its usual way and collects the same data. Common names: `dropdown` for a single choice, `slider` for a number, `cardSort` for a grid of picks, `card` or `table` for conjoint profiles.",
  },
  "osl/multiline": {
    value: "`true`",
    description:
      "A paragraph-sized box for a text answer. The answer is the same string either way.",
  },
  "osl/mask": {
    value: 'a mask name, such as `"phone"`',
    description:
      "Helps a respondent type, for example by adding dashes and spaces. The stored value is the unformatted one, so a mask never changes the data; a rule about the data is a `format` or `pattern`, not a mask.",
  },
} as const satisfies Record<string, { value: string; description: string }>;
/** @public */
export type OslAnnotationKey = keyof typeof OSL_ANNOTATION_KEYS;

/**
 * True when a key is in the reserved `osl/` namespace. The namespace is
 * matched without regard to case, so `OSL/widget` is reserved too and is
 * reported instead of passing as another namespace.
 * @public
 */
export function isReservedAnnotationKey(key: string): boolean {
  const slash = key.indexOf("/");
  return (
    slash > 0 && key.slice(0, slash).toLowerCase() === OSL_ANNOTATION_NAMESPACE
  );
}

/**
 * True for a key the specification defines, such as `osl/widget`.
 * @public
 */
export function isDefinedAnnotationKey(key: string): key is OslAnnotationKey {
  return Object.hasOwn(OSL_ANNOTATION_KEYS, key);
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
