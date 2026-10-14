/**
 * External sources for `receive` resources — where an externally-bound
 * value comes from at runtime.
 *
 *   - `queryString`: a URL query parameter.
 *   - `participantSource`: a sample-source field (panel attribute).
 *   - `constant`: a hardcoded literal (string/number/boolean/null/array/object).
 */
import { z } from "zod";

export const ExternalSourceSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("queryString"),
    key: z.string().min(1),
  }),
  z.object({
    kind: z.literal("participantSource"),
    key: z.string().min(1),
  }),
  z.object({
    kind: z.literal("constant"),
    value: z
      .union([z.string(), z.number(), z.boolean(), z.null()])
      .or(z.array(z.any()))
      .or(z.record(z.string(), z.any())),
  }),
]);
export type ExternalSource = z.infer<typeof ExternalSourceSchema>;
