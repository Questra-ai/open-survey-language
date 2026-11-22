/**
 * `VarPrimitiveKind` — the primitive value kinds a `var` can
 * declare. Used as the `items` element type of an array-typed var.
 *
 * The var resource's `type` field is the discriminator at the
 * resource root (see `../resources/var.ts`); this enum just
 * enumerates the primitive kinds (`string` / `number` / `integer` /
 * `boolean` / `null`) so they can be reused for `items`.
 */
import { z } from "zod";

export const VarPrimitiveKindSchema = z.enum([
  "string",
  "number",
  "integer",
  "boolean",
  "null",
]);
export type VarPrimitiveKind = z.infer<typeof VarPrimitiveKindSchema>;
