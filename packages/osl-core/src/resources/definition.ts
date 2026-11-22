/** Generic resource contracts. No host APIs or domain-specific output rules. */
import { z } from "zod";
import type { ResourceKindSpec } from "./registry.ts";
import type { OutputContext } from "../expressions/resource-types.ts";
import { schemaValueType } from "../shared/schema-value-type.ts";
import type { ValueType } from "../expressions/value-types.ts";

export type OutputDefinition<R = unknown> = {
  schema: z.ZodType;
  description: string;
  example: string;
  kind?: "property" | "method";
  type?: (resource: R, context: OutputContext) => ValueType;
  /**
   * When only some resources of the kind have the member: `when` says which,
   * and `otherwise` explains its absence. Omitted means every resource has it.
   */
  availability?: { when: (resource: R) => boolean; otherwise: string };
};
export type ResourceOutputs<R = unknown> = Readonly<
  Record<string, OutputDefinition<R>>
>;

/** The independently refined whole snapshot can build on this same shape. */
export function outputSchema<const O extends ResourceOutputs<never>>(
  outputs: O,
) {
  return z
    .object(
      Object.fromEntries(
        Object.entries(outputs).map(([name, output]) => [name, output.schema]),
      ) as { [K in keyof O]: O[K]["schema"] },
    )
    .strict();
}

/** Nullability does not make an array a scalar; mixed/unknown shapes stay unknown. */
export function outputIsArray(type: ValueType): boolean | undefined {
  if (typeof type === "object" && type.type === "union") {
    const states = type.options.filter((t) => t !== "null").map(outputIsArray);
    return states.length && states.every((s) => s === states[0])
      ? states[0]
      : undefined;
  }
  if (type === "any") return undefined;
  return typeof type === "object" && type.type === "array";
}

/**
 * Normalized schemas own TS input types; output maps own all public member facts.
 * A resource defined here exposes exactly its declared members: an expression
 * reading any other member is rejected.
 */
export function defineResource<R extends { kind: string }>(
  spec: Omit<
    ResourceKindSpec<R>,
    "exposes" | "outputs" | "outputType" | "closedOutputs"
  > & {
    inputBinding: true;
    members: ResourceOutputs<R>;
  },
): ResourceKindSpec<R> & { inputBinding: true };
export function defineResource<R extends { kind: string }>(
  spec: Omit<
    ResourceKindSpec<R>,
    "exposes" | "outputs" | "outputType" | "closedOutputs"
  > & { members: ResourceOutputs<R> },
): ResourceKindSpec<R>;
export function defineResource<R extends { kind: string }>(
  spec: Omit<
    ResourceKindSpec<R>,
    "exposes" | "outputs" | "outputType" | "closedOutputs"
  > & {
    members: ResourceOutputs<R>;
  },
): ResourceKindSpec<R> {
  const { members, ...rest } = spec;
  return {
    ...rest,
    members,
    exposes: {
      value: "value" in members,
      presented: "presented" in members,
      answered: "answered" in members,
    },
    closedOutputs: true as const,
    outputs: Object.fromEntries(
      Object.entries(members).map(([name, member]) => [
        name,
        {
          available: true,
          array: outputIsArray(schemaValueType(member.schema)),
        },
      ]),
    ),
    outputType(resource, member, context) {
      const output = Object.hasOwn(members, member)
        ? members[member]
        : undefined;
      return (
        output?.type?.(resource, context) ??
        (output ? schemaValueType(output.schema) : undefined)
      );
    },
  };
}

/**
 * Whether a declared resource has a member that its kind declares
 * conditionally (such as `selected` only where `choices` is declared):
 * `undefined` when the kind does not declare the member, `true` when the
 * resource has it, or the reason it does not.
 */
export function memberAvailableOn(
  spec: Pick<ResourceKindSpec<never>, "members"> | undefined,
  resource: { kind: string },
  member: string,
): true | { unavailable: string } | undefined {
  const members = spec?.members;
  if (!members || !Object.hasOwn(members, member)) return undefined;
  const availability = members[member]!.availability;
  return !availability || availability.when(resource as never)
    ? true
    : { unavailable: availability.otherwise };
}
