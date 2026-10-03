/**
 * Provenance — a span of source lines associated with an IR node.
 *
 * Optional metadata so tooling can jump from the canonical IR back to an
 * originating line range when that information is available.
 * verifier and downstream review tooling treat the span as advisory only.
 */
import { z } from "zod";

export const DocSpanSchema = z.object({
  /** Inclusive line number in the source document (1-indexed). */
  startLine: z.number().int().min(1),
  /** Inclusive line number in the source document (1-indexed). */
  endLine: z.number().int().min(1),
  /** Optional verbatim excerpt — useful for review diffs. */
  excerpt: z.string().optional(),
});
export type DocSpan = z.infer<typeof DocSpanSchema>;
