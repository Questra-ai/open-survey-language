/** Explicit normalized resource relationships; these are not arbitrary strings. */
import { z } from "zod";
import { IdentifierSchema } from "./identifier.ts";
import { dynamicField } from "./dynamic-fields.ts";
/** Identity access shared by reference parsing, serialization and authoring tools. */
export const RESOURCE_ID_MEMBER = "id";
export function resourceReferenceSource(name: string): string {
  return `${IdentifierSchema.parse(name)}.${RESOURCE_ID_MEMBER}`;
}
export function resourceReferenceName(source: string): string | undefined {
  const match = /^([A-Za-z][A-Za-z0-9_]*)\.([A-Za-z][A-Za-z0-9_]*)$/.exec(
    source,
  );
  return match?.[2] === RESOURCE_ID_MEMBER ? match[1] : undefined;
}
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
  const source =
    typeof raw === "string" ? /^\$\{([\s\S]+)\}$/.exec(raw)?.[1] : undefined;
  const name = source === undefined ? undefined : resourceReferenceName(source);
  if (!name)
    throw new Error(
      `Expected a native ${targetKind} identity reference (for example ${resourceReferenceSource("Intro")}, without quotes); bare page references must use .id`,
    );
  return {
    kind: "resourceReference" as const,
    targetKind,
    name: IdentifierSchema.parse(name),
  };
}
