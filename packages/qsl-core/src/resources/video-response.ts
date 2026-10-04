/**
 * `videoResponse` — in-browser video (or audio-only) response capture.
 *
 * Respondents record directly in the survey platform; optional file upload
 * is platform-specific (`recording.allowUpload`).
 *
 * Authored as:
 *
 *   videoResponse "Q43" {
 *     prompt = "Record a 30–60 second recap…"
 *     recording = {
 *       minSeconds  = 30
 *       maxSeconds  = 60
 *       audioOnly   = false
 *       allowUpload = false
 *     }
 *   }
 */
import { z } from "zod";
import { IdentifierSchema, type Identifier } from "../shared/identifier.ts";
import {
  INPUT_FIELDS,
  readInputFields,
  type InputFields,
} from "../shared/input-fields.ts";
import {
  RESOURCE_TAG_FIELDS,
  type ResourceTags,
} from "../shared/resource-tags.ts";
import { verifyInputResourceCommon } from "../verifier/input-resource.ts";
import type { HclMapContext, ResourceKindSpec } from "./registry.ts";

/** Qualtrics default max is 180s (3 minutes); ConfirmIt allows up to 600s. */
export const DEFAULT_VIDEO_RESPONSE_MAX_SECONDS = 180;

export const VideoRecordingSpecSchema = z.object({
  /** Minimum recording length in seconds. `0` means no minimum. */
  minSeconds: z.number().int().nonnegative().optional(),
  /** Maximum recording length in seconds. */
  maxSeconds: z.number().int().positive().optional(),
  /** When true, respondents may record audio only (Qualtrics option). */
  audioOnly: z.boolean().optional(),
  /**
   * When true, respondents may upload an existing recording in addition to
   * in-browser capture (Decipher `mediatestimonial.2`; Qualtrics
   * `Configuration.VideoUpload`).
   */
  allowUpload: z.boolean().optional(),
});

export type VideoRecordingSpec = z.infer<typeof VideoRecordingSpecSchema>;

export const VideoResponseResourceSchema = z.object({
  kind: z.literal("videoResponse"),
  name: IdentifierSchema,
  recording: VideoRecordingSpecSchema.optional(),
  ...INPUT_FIELDS,
  ...RESOURCE_TAG_FIELDS,
});

export type VideoResponseResource = {
  kind: "videoResponse";
  name: Identifier;
  recording?: VideoRecordingSpec;
} & InputFields &
  ResourceTags;

export const videoResponseKind: ResourceKindSpec<VideoResponseResource> & {
  inputBinding: true;
} = {
  kind: "videoResponse",
  schema: VideoResponseResourceSchema,
  description:
    "In-browser video or audio response capture. Maps to Qualtrics Video Response (`FileUpload` + `VideoCapture`), ConfirmIt `<VideoCapture>`, and Decipher `mediatestimonial.2` (`mediatestimonial:mintimelimit` / `mediatestimonial:timelimit` / `mediatestimonial:audioonly`).",
  authoring: "named",
  exposes: { presented: true, value: true, answered: true },
  inputBinding: true,
  // Recording values are consumer-specific asset handles; do not invent a URI/object schema.
  outputType: (_resource, member) => (member === "value" ? "any" : undefined),
  fromHcl(label, body, ctx) {
    const name = label!;
    return {
      kind: "videoResponse",
      name,
      ...readInputFields("videoResponse", name, body, ctx),
      ...(readRecording(name, body["recording"], ctx) !== undefined
        ? { recording: readRecording(name, body["recording"], ctx) }
        : {}),
      ...ctx.readResourceTags(body),
      ...ctx.readContested(body),
    };
  },
  verify(resource, ctx) {
    verifyInputResourceCommon(resource, ctx);
    const rec = resource.recording;
    if (!rec) return;
    const min = rec.minSeconds ?? 0;
    const max = rec.maxSeconds ?? DEFAULT_VIDEO_RESPONSE_MAX_SECONDS;
    if (max < min) {
      ctx.emit({
        path: `${ctx.path}.recording`,
        level: "medium",
        reason: `recording.maxSeconds (${max}) must be >= recording.minSeconds (${min})`,
      });
    }
  },
};

function readRecording(
  name: string,
  raw: unknown,
  ctx: HclMapContext,
): VideoRecordingSpec | undefined {
  if (raw === undefined) return undefined;
  if (!ctx.isObject(raw)) {
    throw new Error(
      `videoResponse "${name}" recording must be an object \`{ minSeconds = N, maxSeconds = N, audioOnly = true|false, allowUpload = true|false }\``,
    );
  }
  const out: VideoRecordingSpec = {};
  if (raw["minSeconds"] !== undefined) {
    const minSeconds = ctx.toNumber(raw["minSeconds"]);
    if (
      minSeconds === undefined ||
      !Number.isInteger(minSeconds) ||
      minSeconds < 0
    ) {
      throw new Error(
        `videoResponse "${name}" recording.minSeconds must be a non-negative integer`,
      );
    }
    out.minSeconds = minSeconds;
  }
  if (raw["maxSeconds"] !== undefined) {
    const maxSeconds = ctx.toNumber(raw["maxSeconds"]);
    if (
      maxSeconds === undefined ||
      !Number.isInteger(maxSeconds) ||
      maxSeconds < 1
    ) {
      throw new Error(
        `videoResponse "${name}" recording.maxSeconds must be a positive integer`,
      );
    }
    out.maxSeconds = maxSeconds;
  }
  if (typeof raw["audioOnly"] === "boolean") out.audioOnly = raw["audioOnly"];
  if (typeof raw["allowUpload"] === "boolean")
    out.allowUpload = raw["allowUpload"];
  return out;
}

export function resolvedVideoRecordingBounds(
  recording: VideoRecordingSpec | undefined,
): {
  minSeconds: number;
  maxSeconds: number;
  audioOnly: boolean;
  allowUpload: boolean;
} {
  const minSeconds = recording?.minSeconds ?? 0;
  const maxSeconds =
    recording?.maxSeconds ?? DEFAULT_VIDEO_RESPONSE_MAX_SECONDS;
  return {
    minSeconds,
    maxSeconds,
    audioOnly: recording?.audioOnly ?? false,
    allowUpload: recording?.allowUpload ?? false,
  };
}
