/**
 * `date` — collects a date, or a date and time.
 *
 * Authored as `date "<Name>" { prompt = "...", precision = "month" }`.
 * `precision` is `year`, `month`, `day` (the default), `hour`, `minute` or
 * `second`: a date with a time is a finer precision, not another element.
 * The value is ISO 8601 text without a time zone, written to exactly that
 * precision, such as `"2024-05"` or `"2024-05-31T13:45"`. `min` and `max` are
 * the earliest and latest allowed, as literals or expressions.
 */
import { z } from "zod";
import { IdentifierSchema } from "../shared/identifier.ts";
import { defineResource } from "./definition.ts";
import {
  dateBoundField,
  readTypedInputFields,
  typedInputFields,
  typedInputMembers,
  verifyTypedInput,
} from "./typed-input.ts";

export const DATE_PRECISIONS = [
  "year",
  "month",
  "day",
  "hour",
  "minute",
  "second",
] as const;

/** @public */
export const DateResourceSchema = z.object({
  kind: z.literal("date"),
  name: IdentifierSchema,
  ...typedInputFields("date", ["required", "range"]),
  /** Finest unit collected; defaults to `day`. */
  precision: z.enum(DATE_PRECISIONS).optional(),
  /** Earliest allowed date, at the element's precision. */
  min: dateBoundField(),
  /** Latest allowed date, at the element's precision. */
  max: dateBoundField(),
});

/** @public */
export type DateResource = z.infer<typeof DateResourceSchema>;

export const dateKind = defineResource<DateResource>({
  kind: "date",
  schema: DateResourceSchema,
  description:
    "Date input. Collects a date from a year down to a second (default day), between min and max.",
  authoring: "named",
  inputBinding: true,
  members: typedInputMembers<DateResource>(
    {
      schema: z.string().nullable(),
      description:
        "The submitted date as ISO 8601 text at the element's precision, without a time zone, or null.",
      example: "visited.value",
    },
    "visited",
  ),
  fromHcl(label, body, ctx) {
    const name = label!;
    return {
      kind: "date",
      name,
      ...readTypedInputFields(
        "date",
        name,
        body,
        ctx,
        ["precision"],
        ["min", "max"],
      ),
    } as DateResource;
  },
  verify(resource, ctx) {
    verifyTypedInput(resource, ctx, {
      family: "date",
      defaultPrecision: "day",
    });
  },
});
