import { z } from "zod";

/** The wording is captured at presentation, before later answers can change it. */
export function promptOutput(name: string) {
  return {
    schema: z.string().nullable(),
    description:
      "The most recently presented prompt with translations and piping resolved, or null if never shown.",
    example: `${name}.prompt`,
  };
}
