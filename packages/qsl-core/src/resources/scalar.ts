import { arrayType, unanswered } from "../expressions/value-types.ts";
import { scalarType } from "../shared/answer-types.ts";
/**
 * `scalar` — primitive-typed input binding. Presents a prompt and binds
 * the response to a primitive scalar (text / paragraph / number / integer
 * / boolean / date).
 *
 * Authored as `scalar "<Name>" { prompt = "...", scalar = "text" }`.
 *
 * The inner `scalar` discriminator is intentionally retained — flattening
 * `scalar`/`text`/`paragraph`/... to top-level kinds is a separate
 * decision.
 *
 * Optional `repeat = { min, max, slots? }` turns the binding into a
 * variable-length list of N independent text inputs that share a single
 * prompt — the canonical "list 1..3 reasons" / "name your top 3 questions"
 * / "three name boxes under one title" UI. The bound value becomes an
 * array of the underlying scalar type (`string[]` for text/paragraph,
 * `number[]` for number/integer, etc.); `<Q>.value[i]` reads the i-th
 * slot. The IR keeps a single named binding so prose-grounding and diff
 * alignment stay clean. Adapters map it to each platform's native
 * multi-field text shape: Decipher emits one `<text>` / `<number>` with
 * one `<row>` per slot; platforms with no native list shape fall back to
 * N sibling fields with `_1`/`_2`/... suffixes.
 *
 * Reserved for the open-ended scalar kinds (`text` / `paragraph` /
 * `number` / `integer`); `boolean` / `date` cannot repeat. `slots`
 * (when omitted, defaults to `max`) controls how many input rows the UI
 * renders; `min` / `max` constrain how many the respondent must fill.
 */
import { z } from "zod";
import {
  EntryTraceSpecSchema,
  normalizeEntryTrace,
  type EntryTraceSpec,
} from "../shared/entry-trace.ts";
import { IdentifierSchema, type Identifier } from "../shared/identifier.ts";
import {
  INPUT_FIELDS,
  readInputFields,
  type InputFields,
} from "../shared/input-fields.ts";
import {
  RESOURCE_TAG_FIELDS,
  type ResourceTags,
} from "../shared/resource-tags.ts";
import { verifyInputResourceCommon } from "../verifier/input-resource.ts";
import type { HclMapContext, ResourceKindSpec } from "./registry.ts";

const ScalarKindSchema = z.enum([
  "text",
  "paragraph",
  "number",
  "integer",
  "boolean",
  "date",
]);
type ScalarKind = z.infer<typeof ScalarKindSchema>;

const ENTRY_TRACE_ALLOWED: ReadonlySet<ScalarKind> = new Set([
  "text",
  "paragraph",
]);

const REPEAT_ALLOWED: ReadonlySet<ScalarKind> = new Set([
  "text",
  "paragraph",
  "number",
  "integer",
]);

export const ScalarRepeatSchema = z.object({
  /** Minimum number of slots the respondent must fill. `0` allows skipping the question. */
  min: z.number().int().nonnegative(),
  /** Maximum number of slots the respondent may fill. Must be `>= min`. */
  max: z.number().int().positive(),
  /**
   * Number of input rows the UI renders. Defaults to `max` when omitted.
   * Set this LOWER than `max` only when the prose explicitly distinguishes
   * the visible row count from the answer-count constraint — uncommon.
   */
  slots: z.number().int().positive().optional(),
});

export type ScalarRepeat = z.infer<typeof ScalarRepeatSchema>;

export const ScalarResourceSchema = z.object({
  kind: z.literal("scalar"),
  name: IdentifierSchema,
  scalar: ScalarKindSchema,
  /**
   * Variable-length list-of-N idiom (see top-of-file). When present, the
   * bound value is an array of the underlying scalar type with length in
   * `[min, max]`.
   */
  repeat: ScalarRepeatSchema.optional(),
  /**
   * Sample character length while the respondent types (open ends only).
   * See `EntryTraceSpecSchema`. Incompatible with `repeat`.
   */
  entryTrace: EntryTraceSpecSchema.optional(),
  ...INPUT_FIELDS,
  ...RESOURCE_TAG_FIELDS,
});

export type ScalarResource = {
  kind: "scalar";
  name: Identifier;
  scalar: ScalarKind;
  repeat?: ScalarRepeat;
  entryTrace?: EntryTraceSpec;
} & InputFields &
  ResourceTags;

export const scalarKind: ResourceKindSpec<ScalarResource> & {
  inputBinding: true;
} = {
  kind: "scalar",
  schema: ScalarResourceSchema,
  description:
    "Primitive-typed input. Binds the response to a scalar (text/paragraph/number/integer/boolean/date), or — with `repeat = { min, max }` — a list of N such scalars sharing one prompt. Optional `entryTrace` (text/paragraph only) samples character length while typing into `<name>.entryTrace` (`number[]`).",
  authoring: "named",
  exposes: { presented: true, value: true, answered: true },
  inputBinding: true,
  outputs: {
    entryTrace: { available: true, array: true },
    selected: { array: false },
  },
  outputType(resource, member) {
    if (member === "entryTrace") return arrayType("integer");
    if (member === "value")
      return unanswered(
        resource.repeat
          ? arrayType(scalarType(resource.scalar))
          : scalarType(resource.scalar),
      );
  },
  fromHcl(label, body, ctx) {
    const name = label!;
    const scalar = ctx.stripInterp(body["scalar"]) as ScalarKind | undefined;
    if (!scalar) {
      throw new Error(
        `scalar "${name}" must declare \`scalar = "<text|paragraph|number|integer|boolean|date>"\``,
      );
    }
    const repeat = readRepeat(name, scalar, body["repeat"], ctx);
    const entryTrace = readEntryTrace(
      name,
      scalar,
      repeat,
      body["entryTrace"],
      ctx,
    );
    return {
      kind: "scalar",
      name,
      ...readInputFields("scalar", name, body, ctx),
      scalar,
      ...(repeat !== undefined ? { repeat } : {}),
      ...(entryTrace !== undefined ? { entryTrace } : {}),
      ...ctx.readResourceTags(body),
      ...ctx.readContested(body),
    };
  },
  verify(resource, ctx) {
    verifyInputResourceCommon(resource, ctx);
    if (resource.entryTrace !== undefined) {
      if (!ENTRY_TRACE_ALLOWED.has(resource.scalar)) {
        ctx.emit({
          level: "low",
          path: `${ctx.path}.entryTrace`,
          reason: `entryTrace is only valid on scalar = "text" | "paragraph" (got "${resource.scalar}")`,
        });
      }
      if (resource.repeat !== undefined) {
        ctx.emit({
          level: "low",
          path: `${ctx.path}.entryTrace`,
          reason: "entryTrace is not valid together with repeat",
        });
      }
    }
  },
};

function readEntryTrace(
  name: string,
  scalar: ScalarKind,
  repeat: ScalarRepeat | undefined,
  raw: unknown,
  ctx: HclMapContext,
): EntryTraceSpec | undefined {
  if (raw === undefined) return undefined;
  if (!ENTRY_TRACE_ALLOWED.has(scalar)) {
    throw new Error(
      `scalar "${name}" entryTrace is only valid for scalar = "text" | "paragraph" (got "${scalar}")`,
    );
  }
  if (repeat !== undefined) {
    throw new Error(
      `scalar "${name}" entryTrace is not valid together with repeat`,
    );
  }
  const stripped = ctx.stripInterp(raw);
  if (stripped === true) {
    return normalizeEntryTrace(true);
  }
  if (!ctx.isObject(raw)) {
    throw new Error(
      `scalar "${name}" entryTrace must be \`true\` or \`{ intervalSeconds = N }\``,
    );
  }
  const intervalSeconds = ctx.toNumber(raw["intervalSeconds"]);
  if (
    intervalSeconds === undefined ||
    !(intervalSeconds > 0) ||
    !Number.isFinite(intervalSeconds)
  ) {
    throw new Error(
      `scalar "${name}" entryTrace.intervalSeconds must be a positive number`,
    );
  }
  return { intervalSeconds };
}

function readRepeat(
  name: string,
  scalar: ScalarKind,
  raw: unknown,
  ctx: HclMapContext,
): ScalarRepeat | undefined {
  if (raw === undefined) return undefined;
  if (!ctx.isObject(raw)) {
    throw new Error(
      `scalar "${name}" repeat must be an object \`{ min = N, max = N, slots? = N }\``,
    );
  }
  if (!REPEAT_ALLOWED.has(scalar)) {
    throw new Error(
      `scalar "${name}" repeat is only valid for scalar = "text" | "paragraph" | "number" | "integer" (got "${scalar}")`,
    );
  }
  const min = ctx.toNumber(raw["min"]);
  const max = ctx.toNumber(raw["max"]);
  if (min === undefined || !Number.isInteger(min) || min < 0) {
    throw new Error(
      `scalar "${name}" repeat.min must be a non-negative integer`,
    );
  }
  if (max === undefined || !Number.isInteger(max) || max < 1) {
    throw new Error(`scalar "${name}" repeat.max must be a positive integer`);
  }
  if (max < min) {
    throw new Error(
      `scalar "${name}" repeat.max (${max}) must be >= repeat.min (${min})`,
    );
  }
  const out: ScalarRepeat = { min, max };
  if (raw["slots"] !== undefined) {
    const slots = ctx.toNumber(raw["slots"]);
    if (slots === undefined || !Number.isInteger(slots) || slots < 1) {
      throw new Error(
        `scalar "${name}" repeat.slots must be a positive integer`,
      );
    }
    if (slots < max) {
      throw new Error(
        `scalar "${name}" repeat.slots (${slots}) must be >= repeat.max (${max}); the UI must render at least one row per fillable slot`,
      );
    }
    out.slots = slots;
  }
  return out;
}
