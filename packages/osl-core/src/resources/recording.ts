/**
 * `recording` — the respondent answers with a video or audio recording.
 *
 *   recording "Q22" {
 *     prompt     = "Tell us in your own words what you think of the new packaging."
 *     audioOnly  = false
 *     minSeconds = 10
 *     maxSeconds = 90
 *     optOut     = [{ value = "tech", label = "I'm having issues recording a video" }]
 *   }
 *
 * The value is `{ id, seconds }`: a reference the host resolves and the
 * length. Whether a host also offers an upload, how large a file may be and
 * how long it keeps it are the host's. A platform that can transcribe does;
 * the `transcript` output is valid OSL wherever it is read, and a platform
 * that cannot provide it while the respondent is in the survey says so.
 */
import { z } from "zod";
import { IdentifierSchema } from "../shared/identifier.ts";
import { defineResource } from "./definition.ts";
import { verifyResearchQuestion } from "./research-question.ts";
import {
  readTypedInputFields,
  typedInputFields,
  typedInputMembers,
} from "./typed-input.ts";

/** A recording takes no placeholder, default, disabled state or autoSet. */
const {
  placeholder: _placeholder,
  default: _default,
  disabled: _disabled,
  autoSet: _autoSet,
  ...RECORDING_FIELDS
} = typedInputFields("recording", ["required", "range"]);

/** @public */
export const RecordingResourceSchema = z
  .object({
    kind: z.literal("recording"),
    name: IdentifierSchema,
    ...RECORDING_FIELDS,
    /** Records sound only, without video. */
    audioOnly: z.boolean().optional(),
    /** Shortest accepted recording, in seconds. */
    minSeconds: z.number().int().nonnegative().optional(),
    /** Longest accepted recording, in seconds. */
    maxSeconds: z.number().int().positive().optional(),
  })
  .superRefine((resource, ctx) => {
    if (
      resource.minSeconds !== undefined &&
      resource.maxSeconds !== undefined &&
      resource.minSeconds > resource.maxSeconds
    )
      ctx.addIssue({
        code: "custom",
        path: ["minSeconds"],
        message: "minSeconds must not exceed maxSeconds",
      });
  });

/** @public */
export type RecordingResource = z.infer<typeof RecordingResourceSchema>;

export const recordingKind = defineResource<RecordingResource>({
  kind: "recording",
  schema: RecordingResourceSchema,
  description:
    "Video or audio recording. The answer is `{ id, seconds }`; `audioOnly`, `minSeconds` and `maxSeconds` limit it, and `optOut` offers a way out. A platform that transcribes provides `transcript`.",
  authoring: "named",
  inputBinding: true,
  members: {
    ...typedInputMembers<RecordingResource>(
      {
        schema: z
          .object({ id: z.string(), seconds: z.number().nonnegative() })
          .strict()
          .nullable(),
        description:
          "The recording as `{ id, seconds }`: a reference the host resolves and the length in seconds; null when nothing was recorded.",
        example: "Q22.value.seconds",
      },
      "Q22",
    ),
    presented: {
      schema: z.boolean(),
      description: "Execution presented this element.",
      example: "Q22.presented",
    },
    transcript: {
      schema: z.string().nullable(),
      description:
        "The text of the recording, where the platform transcribes it; null when there is no transcript, or none yet.",
      example: "Q22.transcript",
    },
  },
  fromHcl(label, body, ctx) {
    const name = label!;
    return {
      kind: "recording",
      name,
      ...readTypedInputFields("recording", name, body, ctx, [
        "audioOnly",
        "minSeconds",
        "maxSeconds",
      ]),
    } as RecordingResource;
  },
  verify(resource, ctx) {
    verifyResearchQuestion(resource, ctx);
  },
});
