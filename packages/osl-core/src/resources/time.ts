/**
 * `time` — collects a time of day with no date.
 *
 * Authored as `time "<Name>" { prompt = "...", precision = "minute" }`.
 * `precision` is `hour`, `minute` (the default) or `second`. The value is ISO
 * 8601 text without a time zone, written to exactly that precision, such as
 * `"13:45"`. `min` and `max` are the earliest and latest allowed, as literals
 * or expressions.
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

export const TIME_PRECISIONS = ["hour", "minute", "second"] as const;

/** @public */
export const TimeResourceSchema = z.object({
  kind: z.literal("time"),
  name: IdentifierSchema,
  ...typedInputFields("time", ["required", "range"]),
  /** Finest unit collected; defaults to `minute`. */
  precision: z.enum(TIME_PRECISIONS).optional(),
  /** Earliest allowed time, at the element's precision. */
  min: dateBoundField(),
  /** Latest allowed time, at the element's precision. */
  max: dateBoundField(),
});

/** @public */
export type TimeResource = z.infer<typeof TimeResourceSchema>;

export const timeKind = defineResource<TimeResource>({
  kind: "time",
  schema: TimeResourceSchema,
  description:
    "Time-of-day input with no date, to the hour, minute (default) or second, between min and max.",
  authoring: "named",
  inputBinding: true,
  members: typedInputMembers<TimeResource>(
    {
      schema: z.string().nullable(),
      description:
        "The submitted time of day as ISO 8601 text at the element's precision, without a time zone, or null.",
      example: "woke.value",
    },
    "woke",
  ),
  fromHcl(label, body, ctx) {
    const name = label!;
    return {
      kind: "time",
      name,
      ...readTypedInputFields(
        "time",
        name,
        body,
        ctx,
        ["precision"],
        ["min", "max"],
      ),
    } as TimeResource;
  },
  verify(resource, ctx) {
    verifyTypedInput(resource, ctx, {
      family: "date",
      defaultPrecision: "minute",
    });
  },
});
