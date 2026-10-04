/** Explicit normalized resource relationships; these are not arbitrary strings. */
import { z } from "zod";
import { IdentifierSchema } from "./identifier.ts";
import { dynamicField } from "./dynamic-fields.ts";
export function resourceReferenceSchema<const K extends string>(
  targetKind: K,
  relation: "membership" | "order",
) {
  return dynamicField(
    z
      .object({
        kind: z.literal("resourceReference"),
        targetKind: z.literal(targetKind),
        name: IdentifierSchema,
      })
      .strict(),
    { kind: "reference", targetKind, relation },
  );
}
export const PageReferenceSchema = resourceReferenceSchema(
  "page",
  "membership",
);
export type PageReference = z.infer<typeof PageReferenceSchema>;
export function readResourceReference<const K extends string>(
  raw: unknown,
  targetKind: K,
) {
  const match =
    typeof raw === "string"
      ? /^\$\{([A-Za-z][A-Za-z0-9_]*)\}$/.exec(raw)
      : undefined;
  if (!match)
    throw new Error(
      `Expected a native ${targetKind} reference (for example Intro, without quotes)`,
    );
  return {
    kind: "resourceReference" as const,
    targetKind,
    name: IdentifierSchema.parse(match[1]),
  };
}
