import { DisplayTextSchema } from "../shared/translations.ts";
import {
  TRANSLATION_FIELDS,
  type Translations,
} from "../shared/translations.ts";
/**
 * Asset resources — `image`, `video`, `audio`, and `file`.
 *
 * These four kinds are the canonical declaration of a media/file asset a
 * survey references. They replace the former single `media` kind: rather than
 * discriminating image-vs-video-vs-audio-vs-other by inspecting `mimeType` at
 * runtime, the asset's *kind* is explicit in the IR. This gives the agent (and
 * humans) a structural signal — `image "logo" { ... }` vs `file "report" { ... }`
 * — instead of a stringly-typed MIME.
 *
 *   - `image` — a still image (PNG / JPEG / GIF / WebP / SVG). Rendered via
 *     `<img src="${name.source}" alt="${name.alt}">`.
 *   - `video` — a playable video clip (MP4 / WebM) SHOWN to the respondent.
 *     Rendered via `<video>` / `<source src="${name.source}" type="${name.mimeType}">`.
 *     NOT for capturing a respondent's own recording — use the `videoResponse`
 *     question kind for that.
 *   - `audio` — a playable audio clip (MP3 / WAV). Rendered via
 *     `<audio>` / `<source src="${name.source}" type="${name.mimeType}">`.
 *   - `file` — any asset that is NOT an image, video, or audio (PDF, doc, csv,
 *     zip, …). Usually rendered as a download link: `<a href="${name.source}">`.
 *
 * All four share the same field set and the same `MediaSource` union for
 * `source` (`questra` / `url` / `data` / `local` / `pending`). The `source`
 * shorthand recognizes URI strings (`questra://files/...`, `https://...`,
 * `data:...`) and bare survey filenames (`logo.png` → `local`); the object
 * form (`source = { kind = "...", ... }`) is also accepted.
 *
 * Asset names participate in the program-wide identifier namespace and are in
 * expression scope, exposing `.source` / `.alt` / `.mimeType` / `.width` /
 * `.height` / `.durationMs` (registered in `expressions/members.ts`). Cross-
 * resource checks (unused declaration / MIME canonicalness / strict-pending)
 * live in `verifier/media-references.ts`.
 */
import { z } from "zod";
import { ANNOTATION_FIELDS, type Annotations } from "../shared/annotations.ts";
import { IdentifierSchema, type Identifier } from "../shared/identifier.ts";
import {
  MediaSourceSchema,
  MimeTypeSchema,
  mediaCategoryFromMime,
  parseMediaSourceShorthand,
  type MediaSource,
  type MimeType,
} from "../shared/media-source.ts";
import type { HclMapContext, ResourceKindSpec } from "./registry.ts";

/** The four asset resource kinds. */
export const ASSET_KINDS = ["image", "video", "audio", "file"] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

const ASSET_KIND_SET: ReadonlySet<string> = new Set(ASSET_KINDS);

/** True when a resource kind is one of the four asset kinds. */
export function isAssetKind(kind: string): kind is AssetKind {
  return ASSET_KIND_SET.has(kind);
}

/**
 * The canonical asset kind for a MIME type. Used by adapters when decompiling
 * a platform survey back into OSL IR: an `image/*` MIME yields `image`,
 * `video/*` yields `video`, `audio/*` yields `audio`, and everything else
 * (including an unknown / absent MIME) yields `file`.
 */
export function assetKindForMime(mime: string | undefined): AssetKind {
  switch (mediaCategoryFromMime(mime)) {
    case "image":
      return "image";
    case "video":
      return "video";
    case "audio":
      return "audio";
    default:
      return "file";
  }
}

// ---------------------------------------------------------------------------
// Schema + types
// ---------------------------------------------------------------------------

/**
 * Shared field shape across all four asset kinds. Kept uniform on purpose so
 * adapters and tooling can consume any asset through one `AssetResource` type
 * (the *kind* is the structural signal; the fields are the same).
 */
function assetSchemaFor<K extends AssetKind>(kind: K) {
  return z.object({
    kind: z.literal(kind),
    name: IdentifierSchema,
    /**
     * Where the bytes come from. Always present in the parsed IR (the HCL
     * parser normalizes an absent `source` attribute to `{ kind: "pending" }`).
     * When constructing programs programmatically, set this explicitly.
     */
    source: MediaSourceSchema,
    /**
     * Required when `source.kind` is one of the resolved kinds (`questra`,
     * `url`, `data`); optional when `source.kind` is `pending` or `local`.
     * The verifier enforces the "required when resolved" half.
     */
    mimeType: MimeTypeSchema.optional(),
    /** Accessibility text. Strongly recommended; not required. */
    alt: DisplayTextSchema.optional(),
    /** Pixel width (image / video). */
    width: z.number().int().positive().optional(),
    /** Pixel height (image / video). */
    height: z.number().int().positive().optional(),
    /** Duration in milliseconds (audio / video). */
    durationMs: z.number().int().positive().optional(),
    ...ANNOTATION_FIELDS,
    ...TRANSLATION_FIELDS,
  });
}

export const ImageResourceSchema = assetSchemaFor("image");
export const VideoResourceSchema = assetSchemaFor("video");
export const AudioResourceSchema = assetSchemaFor("audio");
export const FileResourceSchema = assetSchemaFor("file");

export type AssetResourceOf<K extends AssetKind> = {
  kind: K;
  name: Identifier;
  source: MediaSource;
  mimeType?: MimeType;
  alt?: string;
  width?: number;
  height?: number;
  durationMs?: number;
  annotations?: Annotations;
  translations?: Translations;
};

export type ImageResource = AssetResourceOf<"image">;
export type VideoResource = AssetResourceOf<"video">;
export type AudioResource = AssetResourceOf<"audio">;
export type FileResource = AssetResourceOf<"file">;

/** Union of the four asset resource kinds. */
export type AssetResource =
  ImageResource | VideoResource | AudioResource | FileResource;

// ---------------------------------------------------------------------------
// Resource kind specs
// ---------------------------------------------------------------------------

const ASSET_KIND_DESCRIPTIONS: Record<AssetKind, string> = {
  image:
    'Image asset (PNG / JPEG / GIF / WebP / SVG). Rendered from content fields via `<img src="${name.source}" alt="${name.alt}">`. Source may be `pending` for images whose bytes are TBD.',
  video:
    'Video asset SHOWN to the respondent (MP4 / WebM). Rendered via `<video>` / `<source src="${name.source}" type="${name.mimeType}">`. Use the `videoResponse` question kind to CAPTURE a respondent recording — `video` is for playback only. Source may be `pending`.',
  audio:
    'Audio asset (MP3 / WAV). Rendered via `<audio>` / `<source src="${name.source}" type="${name.mimeType}">`. Source may be `pending`.',
  file: 'Generic file asset — anything that is NOT an image, video, or audio (PDF, doc, csv, zip, …). Usually rendered as a download link: `<a href="${name.source}">`. Source may be `pending`.',
};

function makeAssetKindSpec<K extends AssetKind>(
  kind: K,
  schema: z.ZodType<AssetResourceOf<K>>,
): ResourceKindSpec<AssetResourceOf<K>> {
  return {
    kind,
    schema,
    description: ASSET_KIND_DESCRIPTIONS[kind],
    authoring: "named",
    // Asset names participate in expression scope (authors reference members
    // via `${name.source}` etc.) but assets are not presented, carry no
    // respondent value, and aren't answered — the registered asset members
    // live in `expressions/members.ts`.
    exposes: { presented: false, value: false, answered: false },
    outputs: {
      source: { available: true },
      alt: { available: true },
      mimeType: { available: true },
      width: { available: true },
      height: { available: true },
      durationMs: { available: true },
    },
    fromHcl(label, body, ctx) {
      const name = label!;
      const source = readAssetSource(kind, name, body["source"], ctx);
      const mimeType = readMimeType(kind, name, body["mimeType"], ctx);
      const alt = readOptionalString(body["alt"], ctx);
      const width = ctx.toNumber(body["width"]);
      const height = ctx.toNumber(body["height"]);
      const durationMs = ctx.toNumber(body["durationMs"]);
      return {
        kind,
        name,
        source,
        ...(mimeType !== undefined ? { mimeType } : {}),
        ...(alt !== undefined ? { alt } : {}),
        ...(width !== undefined ? { width } : {}),
        ...(height !== undefined ? { height } : {}),
        ...(durationMs !== undefined ? { durationMs } : {}),
      } as AssetResourceOf<K>;
    },
    verify(resource, ctx) {
      if (
        resource.source.kind !== "pending" &&
        resource.source.kind !== "local" &&
        resource.mimeType === undefined
      ) {
        ctx.emit({
          path: ctx.path,
          level: "low",
          reason: `${kind} "${resource.name}" has a concrete source (kind="${resource.source.kind}") but no \`mimeType\`. Concrete sources require a MIME so adapters can translate correctly. Add \`mimeType = "..."\` (e.g. "image/png"), or use a local filename / pending source if the asset isn't ready yet.`,
        });
      }
      // Record this name in scope so duplicate-name detection works. Asset
      // names DO collide with other resource kinds — they share the
      // program-wide identifier namespace.
      ctx.scope.declared.set(resource.name, resource.kind);
    },
  };
}

export const imageKind = makeAssetKindSpec("image", ImageResourceSchema);
export const videoKind = makeAssetKindSpec("video", VideoResourceSchema);
export const audioKind = makeAssetKindSpec("audio", AudioResourceSchema);
export const fileKind = makeAssetKindSpec("file", FileResourceSchema);

/** All four asset kind specs, in declaration order (image, video, audio, file). */
export const ASSET_KIND_SPECS = [
  imageKind,
  videoKind,
  audioKind,
  fileKind,
] as const;

// ---------------------------------------------------------------------------
// HCL field readers
// ---------------------------------------------------------------------------

function readAssetSource(
  kind: AssetKind,
  name: string,
  raw: unknown,
  ctx: HclMapContext,
): MediaSource {
  // Absent source → pending. This is the common case for prose-driven
  // authoring where the asset is mentioned but no bytes exist yet.
  if (raw === undefined) return { kind: "pending" };

  // String shorthand: `source = "questra://files/abc123"` / `"logo.png"` etc.
  const stripped = ctx.stripInterp(raw);
  if (typeof stripped === "string") {
    const parsed = parseMediaSourceShorthand(stripped);
    if (parsed) return parsed;
    throw new Error(
      `${kind} "${name}" source string "${stripped}" is not a recognized shorthand. Use \`questra://files/{id}\`, \`https://...\`, \`data:...\`, a survey filename (e.g. \`logo.png\`), or the object form \`source = { kind = "...", ... }\`.`,
    );
  }

  // Object form: `source = { kind = "...", ... }`.
  if (!ctx.isObject(raw)) {
    throw new Error(
      `${kind} "${name}" source must be a URI string or an object \`{ kind = "...", ... }\` (got ${JSON.stringify(raw)}).`,
    );
  }
  const node = raw;
  const sourceKind = ctx.stripInterp(node["kind"]) as string | undefined;
  switch (sourceKind) {
    case "questra": {
      const fileId = ctx.stripInterp(node["fileId"]) as string | undefined;
      if (typeof fileId !== "string" || fileId.length === 0) {
        throw new Error(
          `${kind} "${name}" source.questra requires \`fileId = "..."\``,
        );
      }
      return { kind: "questra", fileId };
    }
    case "url": {
      const url = ctx.stripInterp(node["url"]) as string | undefined;
      if (typeof url !== "string" || url.length === 0) {
        throw new Error(
          `${kind} "${name}" source.url requires \`url = "..."\``,
        );
      }
      return { kind: "url", url };
    }
    case "data": {
      const dataUri = ctx.stripInterp(node["dataUri"]) as string | undefined;
      if (typeof dataUri !== "string" || !dataUri.startsWith("data:")) {
        throw new Error(
          `${kind} "${name}" source.data requires \`dataUri = "data:..."\``,
        );
      }
      return { kind: "data", dataUri };
    }
    case "local": {
      const filename = ctx.stripInterp(node["filename"]) as string | undefined;
      if (typeof filename !== "string" || filename.trim().length === 0) {
        throw new Error(
          `${kind} "${name}" source.local requires \`filename = "..."\``,
        );
      }
      return { kind: "local", filename: filename.trim() };
    }
    case "pending": {
      const reason = ctx.stripInterp(node["reason"]) as string | undefined;
      return reason ? { kind: "pending", reason } : { kind: "pending" };
    }
    case undefined:
      throw new Error(
        `${kind} "${name}" source object missing \`kind\` discriminator. Use \`{ kind = "questra"|"url"|"data"|"local"|"pending", ... }\`.`,
      );
    default:
      throw new Error(
        `${kind} "${name}" source.kind "${sourceKind}" is not one of: questra, url, data, local, pending.`,
      );
  }
}

function readMimeType(
  kind: AssetKind,
  name: string,
  raw: unknown,
  ctx: HclMapContext,
): MimeType | undefined {
  if (raw === undefined) return undefined;
  const stripped = ctx.stripInterp(raw);
  if (typeof stripped !== "string" || stripped.length === 0) {
    throw new Error(
      `${kind} "${name}" mimeType must be a string like "image/png" (got ${JSON.stringify(raw)}).`,
    );
  }
  return stripped;
  // Note: we do NOT enforce the MIME taxonomy here — the verifier surfaces
  // non-canonical MIMEs as findings (medium severity). Throwing would make
  // adapter round-trip impossible for legacy / vendor MIMEs.
}

function readOptionalString(
  raw: unknown,
  ctx: HclMapContext,
): string | undefined {
  if (raw === undefined) return undefined;
  const stripped = ctx.stripInterp(raw);
  if (typeof stripped !== "string") return undefined;
  return stripped;
}

// ---------------------------------------------------------------------------
// Program-level helpers (used by tooling, adapters, language services)
// ---------------------------------------------------------------------------

/**
 * Filter a `Program` to its asset resources (`image` / `video` / `audio` /
 * `file`) only, with the type narrowed to `AssetResource`.
 */
export function getAssetResources(
  program: ReadonlyArray<{ kind: string }>,
): AssetResource[] {
  return program.filter((r): r is AssetResource => isAssetKind(r.kind));
}

/** Narrow a resource to the asset union. */
export function isAssetResource<T extends { kind: string }>(
  resource: T,
): resource is T & AssetResource {
  return isAssetKind(resource.kind);
}

/**
 * Filter a `Program` to asset resources whose source is pending. Used by
 * tooling that enumerates "what assets does this program still need" — the
 * language services display this list, the platform-services push step blocks
 * on a non-empty result, the agent surfaces it during eval reports.
 */
export function getPendingAssets(
  program: ReadonlyArray<{ kind: string }>,
): AssetResource[] {
  return getAssetResources(program).filter((a) => a.source.kind === "pending");
}
