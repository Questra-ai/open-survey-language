/**
 * Media source — where the bytes for a `media` declaration come from.
 *
 * Five kinds:
 *   - `local` — a bare survey-relative filename (`source = "logo.png"`).
 *     Preferred authoring form for Program conversion and Review. Reserved
 *     prefix `catalog/{id}` refers to bundled dictionary tables (e.g.
 *     `catalog/us-zip-state`); Program materializes those into survey files
 *     during media resolve. Local sources stay local — they are not rewritten
 *     to `questra://`.
 *   - `questra` — legacy `questra://files/{id}` URI into Questra storage.
 *     Still parsed for older IR; new Program conversion should not emit it.
 *   - `url` — an `https://` URL the runtime fetches at render time.
 *   - `data` — an inline `data:` URI carrying the bytes directly.
 *   - `pending` — bytes are TBD with no filename contract. A peer of the
 *     resolved kinds, NOT an error state. Verifiers, language services,
 *     and adapters all accept pending sources without blocking; the
 *     platform-services push step is the one place that rejects them
 *     (gated by `verifyProgram(..., { strictPending: true })`).
 *
 * URI / filename shorthand: HCL authors may write `source = "<uri-or-name>"`
 * (a plain string). `parseMediaSourceShorthand` recognizes URI schemes and
 * otherwise treats non-empty strings without `://` as `local` filenames.
 */

import { z } from "zod";

const QUESTRA_FILE_URI_RE = /^questra:\/\/files\/(.+)$/;
const HTTPS_URL_RE = /^https?:\/\//;
const DATA_URI_RE = /^data:/;

export const QUESTRA_PENDING_URI_PREFIX = "questra://pending/";

export const QuestraSourceSchema = z.object({
  kind: z.literal("questra"),
  fileId: z.string().min(1),
});

export const UrlSourceSchema = z.object({
  kind: z.literal("url"),
  url: z.string().min(1),
});

export const DataSourceSchema = z.object({
  kind: z.literal("data"),
  dataUri: z.string().regex(/^data:/, "must be a data: URI"),
});

export const LocalSourceSchema = z.object({
  kind: z.literal("local"),
  /**
   * Survey file name (relative), e.g. `embedded-001.png`, `brands.xlsx`,
   * or reserved catalog paths like `catalog/us-zip-state`.
   */
  filename: z.string().min(1),
});

export const PendingSourceSchema = z.object({
  kind: z.literal("pending"),
  /**
   * Free-text note describing why the source is pending — useful for
   * the human (or service) who will fill in the bytes later. Optional.
   */
  reason: z.string().optional(),
});

export const MediaSourceSchema = z.discriminatedUnion("kind", [
  QuestraSourceSchema,
  UrlSourceSchema,
  DataSourceSchema,
  LocalSourceSchema,
  PendingSourceSchema,
]);

export type MediaSource = z.infer<typeof MediaSourceSchema>;
export type QuestraSource = z.infer<typeof QuestraSourceSchema>;
export type UrlSource = z.infer<typeof UrlSourceSchema>;
export type DataSource = z.infer<typeof DataSourceSchema>;
export type LocalSource = z.infer<typeof LocalSourceSchema>;
export type PendingSource = z.infer<typeof PendingSourceSchema>;

/** True when `raw` can be treated as a relative survey filename (not a URI). */
export function isLocalFilenameShorthand(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return false;
  if (trimmed.includes("://")) return false;
  // Reserved: authors historically wrote `source = "pending"`; that is not a
  // filename — use the object form or a real survey filename instead.
  if (trimmed.toLowerCase() === "pending") return false;
  return true;
}

/**
 * Canonical MIME taxonomy. Keep tight on purpose — every entry is one
 * an adapter knows how to translate. Out-of-enum MIMEs round-trip
 * (we accept anything via `MimeTypeOpenSchema`) but the verifier emits
 * a `medium` finding for adapter-translation risk.
 */
export const CANONICAL_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/svg+xml",
  "video/mp4",
  "video/webm",
  "audio/mp3",
  "audio/wav",
] as const;

export type CanonicalMimeType = (typeof CANONICAL_MIME_TYPES)[number];

export const CANONICAL_MIME_SET: ReadonlySet<string> = new Set(
  CANONICAL_MIME_TYPES,
);

/**
 * Permissive MIME type schema — any `type/subtype` string. Authors are
 * encouraged to use the canonical set; the verifier flags non-canonical
 * values rather than rejecting them, so legacy / vendor MIMEs don't
 * break round-trip.
 */
export const MimeTypeSchema = z
  .string()
  .min(3)
  .regex(/^[a-zA-Z][a-zA-Z0-9!#$&^_+-]*\/[a-zA-Z0-9][a-zA-Z0-9!#$&^_+.-]*$/, {
    message: 'must be a valid MIME type (e.g. "image/png")',
  });

export type MimeType = z.infer<typeof MimeTypeSchema>;

export type MediaCategory = "image" | "video" | "audio" | "unknown";

/**
 * Coarse category derived from a MIME type's leading segment. Used by
 * tooling that needs to know "this is going to be an image" without
 * caring about the specific format — e.g. an adapter picking which
 * native element family to emit when the source is pending.
 */
export function mediaCategoryFromMime(mime: string | undefined): MediaCategory {
  if (!mime) return "unknown";
  const slash = mime.indexOf("/");
  if (slash === -1) return "unknown";
  const head = mime.slice(0, slash).toLowerCase();
  if (head === "image") return "image";
  if (head === "video") return "video";
  if (head === "audio") return "audio";
  return "unknown";
}

/**
 * Parse a URI / filename shorthand into a `MediaSource`. Recognized shapes:
 *
 *   - `questra://files/{id}` → `{ kind: 'questra', fileId: '{id}' }`
 *   - `https://...` / `http://...` → `{ kind: 'url', url: '...' }`
 *   - `data:...` → `{ kind: 'data', dataUri: '...' }`
 *   - any other non-empty string without `://` → `{ kind: 'local', filename }`
 *
 * Returns `undefined` when the input is empty or contains `://` without
 * matching a known scheme, so callers can fall back to the object form.
 */
export function parseMediaSourceShorthand(
  raw: string,
): MediaSource | undefined {
  const match = raw.match(QUESTRA_FILE_URI_RE);
  if (match) {
    const fileId = match[1]!;
    return { kind: "questra", fileId };
  }
  if (HTTPS_URL_RE.test(raw)) return { kind: "url", url: raw };
  if (DATA_URI_RE.test(raw)) return { kind: "data", dataUri: raw };
  if (isLocalFilenameShorthand(raw)) {
    return { kind: "local", filename: raw.trim() };
  }
  return undefined;
}

/**
 * Render a `MediaSource` as a URI / filename shorthand when possible, else
 * `undefined` for kinds without a one-line representation (currently
 * pending). Used by the (future) HCL serializer and by adapters that
 * need a single-string placeholder.
 */
export function renderMediaSourceShorthand(
  source: MediaSource,
): string | undefined {
  switch (source.kind) {
    case "questra":
      return `questra://files/${source.fileId}`;
    case "url":
      return source.url;
    case "data":
      return source.dataUri;
    case "local":
      return source.filename;
    case "pending":
      return undefined;
  }
}

/**
 * The canonical placeholder URI emitted by adapters when a pending
 * source has to be projected into a platform-native string field
 * (Decipher `<image src="">`, Alchemer `image_url`, etc.). The
 * `<mediaName>` tail lets adapters round-trip the original media
 * name through the placeholder.
 */
export function pendingPlaceholderUri(mediaName: string): string {
  return `${QUESTRA_PENDING_URI_PREFIX}${mediaName}`;
}

/**
 * If `value` is a `questra://pending/<name>` URI, return `<name>`.
 * Otherwise return `undefined`. Adapters use this to detect their own
 * placeholder on parse and re-hydrate the pending discriminator.
 */
export function extractPendingPlaceholderName(
  value: string,
): string | undefined {
  if (!value.startsWith(QUESTRA_PENDING_URI_PREFIX)) return undefined;
  const tail = value.slice(QUESTRA_PENDING_URI_PREFIX.length);
  return tail.length > 0 ? tail : undefined;
}
