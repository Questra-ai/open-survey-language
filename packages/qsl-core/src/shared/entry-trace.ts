/**
 * `entryTrace` — open-end character-length sampling while the respondent types.
 *
 * Used for TRC-style telemetry: sample `length(currentText)` on an interval
 * and persist the series as `<name>.entryTrace` (`number[]`). Peak / max is
 * derived later via `max(<name>.entryTrace)` when needed — not a first-class
 * binding.
 *
 * Authoring accepts `true` (default interval 0.5s) or
 * `{ intervalSeconds = N }`. IR always stores the object form.
 */
import { z } from "zod";

/** TRC default: sample every half second. */
export const DEFAULT_ENTRY_TRACE_INTERVAL_SECONDS = 0.5;

export const EntryTraceSpecSchema = z.object({
  /** Seconds between length samples. Must be > 0. */
  intervalSeconds: z.number().positive(),
});

export type EntryTraceSpec = z.infer<typeof EntryTraceSpecSchema>;

/** Authoring union before IR normalization. */
export const EntryTraceAuthoringSchema = z.union([
  z.literal(true),
  EntryTraceSpecSchema,
]);

export type EntryTraceAuthoring = z.infer<typeof EntryTraceAuthoringSchema>;

/** Normalize authoring `true` / object into a concrete IR spec. */
export function normalizeEntryTrace(
  raw: EntryTraceAuthoring | EntryTraceSpec | undefined,
): EntryTraceSpec | undefined {
  if (raw === undefined) return undefined;
  if (raw === true) {
    return { intervalSeconds: DEFAULT_ENTRY_TRACE_INTERVAL_SECONDS };
  }
  return raw;
}
