/**
 * `ComputePrimitiveKind` — the primitive value kinds a `compute` can
 * declare. Used as the `items` element type of an array-typed compute.
 *
 * The compute resource's `type` field is the discriminator at the
 * resource root (see `../resources/compute.ts`); this enum just
 * enumerates the primitive kinds (`string` / `number` / `integer` /
 * `boolean` / `null`) so they can be reused for `items`.
 */
import { z } from "zod";

export const ComputePrimitiveKindSchema = z.enum([
  "string",
  "number",
  "integer",
  "boolean",
  "null",
]);
export type ComputePrimitiveKind = z.infer<typeof ComputePrimitiveKindSchema>;
