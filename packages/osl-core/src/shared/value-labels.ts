/**
 * `choices` on a `param` or a `var`: labels for the values the element can
 * hold, as `[{ value, label }]`. They only add labels, so a code can be read
 * as `<name>.selected.label` and the verifier can check comparisons against
 * the declared values. Labels are translatable; a translation addresses each
 * entry by its value.
 */
import { z } from "zod";
import { ContentSchema } from "./content.ts";
import type { HclMapContext } from "../resources/registry.ts";

export function valueLabelsSchema<V extends z.ZodType>(value: V) {
  return z
    .array(z.object({ value, label: ContentSchema }).strict())
    .min(1)
    .superRefine((entries, ctx) => {
      const seen = new Set<string>();
      entries.forEach((entry, i) => {
        const value = (entry as { value: unknown }).value;
        const key = `${typeof value}:${JSON.stringify(value)}`;
        if (seen.has(key))
          ctx.addIssue({
            code: "custom",
            path: [i, "value"],
            message: "choices values must be unique by type and value",
          });
        seen.add(key);
      });
    });
}

/** `<name>.selected`: one labelled value. */
export const LabelledValueSchema = z.object({
  value: z.union([z.string(), z.number(), z.boolean()]),
  label: z.string(),
});

/** Read `choices = [{ value, label }, …]` from HCL; undefined when absent. */
export function readValueLabels(
  raw: unknown,
  owner: string,
  ctx: HclMapContext,
): Array<{ value: unknown; label: unknown }> | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw))
    throw new Error(
      `${owner} choices must be a list of \`{ value, label }\` entries`,
    );
  return raw.map((entry) => {
    if (!ctx.isObject(entry))
      throw new Error(
        `${owner} choices must be a list of \`{ value, label }\` entries`,
      );
    for (const key of Object.keys(entry))
      if (key !== "value" && key !== "label")
        throw new Error(
          `Unknown attribute "${key}" on a ${owner} choice; a choice here is \`{ value, label }\``,
        );
    return {
      value: ctx.stripInterp(entry["value"]),
      label: ctx.readContent(entry["label"]),
    };
  });
}
