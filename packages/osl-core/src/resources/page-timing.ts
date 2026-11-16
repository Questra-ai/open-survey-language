import { IdentifierSchema } from "../shared/identifier.ts";
import { RESOURCE_ID_MEMBER } from "../shared/resource-reference.ts";
import type { PageResource } from "./page.ts";
/** Pure reference helpers; hosts own page resolution, visit identity and storage. */
import { z } from "zod";
import { outputSchema } from "./definition.ts";

export const pageOutputs = {
  [RESOURCE_ID_MEMBER]: {
    schema: IdentifierSchema,
    description:
      "Stable declared page identity, equal to its name. Available before any visit; use pageName.id in page membership (page = pageName.id). This is not a visit ID.",
    example: "intro.id",
  },
  telemetry: {
    schema: z
      .object({ elapsedSeconds: z.number().nonnegative().nullable() })
      .strict(),
    description:
      "Server-inferred page turnaround time. elapsedSeconds is number | null: null before a visit, grows from render-packet send until an accepted advancing response, then freezes. Includes network delay and time away; not reading or visibility evidence.",
    example: "intro.telemetry.elapsedSeconds",
  },
};
/** @public */
export const PageOutputSchema = outputSchema(pageOutputs);
/** @public */
export type PageOutput = z.infer<typeof PageOutputSchema>;

/** Trusted server milliseconds in one nondecreasing time domain. @public */
export type PageVisitTiming = Readonly<{
  visitId: string;
  sentAtMs: number;
  finalizedAtMs: number | null;
}>;

function timestamp(value: number) {
  if (!Number.isFinite(value))
    throw new RangeError("Server time must be finite");
}
function duration(start: number, end: number) {
  timestamp(start);
  timestamp(end);
  const elapsed = (end - start) / 1000;
  if (!Number.isFinite(elapsed) || elapsed < 0)
    throw new RangeError(
      "Server time must not precede page send time or overflow",
    );
  return elapsed;
}

/** Start at send; reuse the same identity for retries/resume. @public */
export function startPageVisit(
  visitId: string,
  sentAtMs: number,
  previous?: PageVisitTiming,
): PageVisitTiming {
  if (!visitId.trim())
    throw new TypeError("A nonempty visit identity is required");
  timestamp(sentAtMs);
  if (previous?.visitId === visitId) return previous;
  return Object.freeze({ visitId, sentAtMs, finalizedAtMs: null });
}

/** Call only for the accepted response that advances this visit. @public */
export function finalizePageVisit(
  visit: PageVisitTiming,
  acceptedAtMs: number,
): PageVisitTiming {
  timestamp(acceptedAtMs);
  if (visit.finalizedAtMs !== null) return visit;
  duration(visit.sentAtMs, acceptedAtMs);
  return Object.freeze({ ...visit, finalizedAtMs: acceptedAtMs });
}

/** Snapshot at a trusted server time; no ambient or client clock. @public */
export function pageTimingOutput(
  page: PageResource,
  visit: PageVisitTiming | null,
  nowMs: number,
): PageOutput {
  timestamp(nowMs);
  return {
    id: IdentifierSchema.parse(page.name),
    telemetry: {
      elapsedSeconds:
        visit === null
          ? null
          : duration(visit.sentAtMs, visit.finalizedAtMs ?? nowMs),
    },
  };
}
