/**
 * Shared contract of the typed inputs: `text`, `number`, `date`, `time`,
 * `textList` and `numberList`. Each element module spreads the fields it
 * accepts; a field an element does not list is unknown on it.
 */
import { z } from "zod";
import { promptOutput } from "./prompt-output.ts";
import { ChoiceValueSchema } from "../shared/choice.ts";
import { ContentSchema } from "../shared/content.ts";
import { expressionField } from "../shared/expression.ts";
import { literalExpressionValue } from "../shared/expression-result.ts";
import { INPUT_FIELDS, readInputFields } from "../shared/input-fields.ts";
import { portablePatternIssue } from "../shared/pattern.ts";
import { ELEMENT_FIELDS } from "../shared/element-fields.ts";
import { DisplayTextSchema } from "../shared/translations.ts";
import {
  unionType,
  valueTypeOf,
  type ValueType,
} from "../expressions/value-types.ts";
import { verifyInputResourceCommon } from "../verifier/input-resource.ts";
import type { OutputDefinition } from "./definition.ts";
import type { HclMapContext, VerifyContext } from "./registry.ts";

const SHARED_FIELDS = INPUT_FIELDS;

/**
 * Opt-out boxes such as "Don't know": ticking one clears the answer, skips
 * validation and satisfies a required question. Its value is stored beside
 * the answer, in the `optOut` output.
 */
export const OptOutSchema = z
  .array(z.object({ value: ChoiceValueSchema, label: ContentSchema }).strict())
  .min(1)
  .superRefine((entries, ctx) => {
    const seen = new Set<string>();
    entries.forEach((entry, i) => {
      const key = `${typeof entry.value}:${JSON.stringify(entry.value)}`;
      if (seen.has(key))
        ctx.addIssue({
          code: "custom",
          path: [i, "value"],
          message: "optOut values must be unique by type and value",
        });
      seen.add(key);
    });
  });

/** Built-in failures whose wording `messages` may replace. */
export type MessageKey = "required" | "range" | "length" | "format" | "sum";

/**
 * `messages` accepts only the failures that can occur on the element: any
 * other key is unknown. Each message is content, so it is translatable.
 */
export function messagesSchema(keys: readonly MessageKey[]) {
  return z
    .object(
      Object.fromEntries(keys.map((key) => [key, ContentSchema.optional()])),
    )
    .strict();
}

/** HCL → IR for `messages`: each string is content, anything else is left for the schema. */
export function readMessages(raw: unknown, ctx: HclMapContext): unknown {
  if (!ctx.isObject(raw)) return ctx.mapValue(raw);
  return Object.fromEntries(
    Object.entries(raw).map(([key, value]) => [
      key,
      typeof value === "string" ? ctx.readContent(value) : ctx.mapValue(value),
    ]),
  );
}

/** Fields every typed input accepts. */
export function typedInputFields<K extends string>(
  kind: K,
  messageKeys: readonly MessageKey[],
) {
  return {
    ...SHARED_FIELDS,
    ...ELEMENT_FIELDS,
    prompt: ContentSchema.refine(
      (text) => text.trim().length > 0,
      `${kind}.prompt must contain nonempty content`,
    ),
    /** Hint shown in an empty box; plain text, translatable. */
    placeholder: DisplayTextSchema.optional(),
    optOut: OptOutSchema.optional(),
    messages: messagesSchema(messageKeys).optional(),
  };
}

/** Length, format and pattern limits of the text family, applied to each entry of a list. */
export const TEXT_LIMIT_FIELDS = {
  minLength: z.number().int().nonnegative().optional(),
  maxLength: z.number().int().positive().optional(),
  format: z.enum(["email", "phone", "url"]).optional(),
  pattern: z.string().min(1).optional(),
};

/** How many entries a list takes. */
export const LIST_COUNT_FIELDS = {
  minEntries: z
    .number()
    .int()
    .positive()
    .optional()
    .describe(
      "Fewest entries in a nonempty answer; defaults to 1. Only optional = true permits no entries.",
    ),
  maxEntries: z.number().int().positive().describe("Most entries."),
};

/** The allowed range of a number, or of each number in a list. */
export const NUMBER_LIMIT_FIELDS = {
  /** Only whole numbers are allowed. */
  integer: z.boolean().optional(),
  min: z.number().optional().describe("Smallest allowed number."),
  max: z.number().optional().describe("Largest allowed number."),
};

type Bounds = { min?: unknown; max?: unknown };
type EntryCounts = { minEntries?: number; maxEntries?: number };
type Lengths = { minLength?: number; maxLength?: number };

/** `minEntries`, which defaults to 1, must not exceed `maxEntries`. */
export function checkEntryCounts(value: EntryCounts, ctx: z.RefinementCtx) {
  if (
    value.maxEntries !== undefined &&
    (value.minEntries ?? 1) > value.maxEntries
  )
    ctx.addIssue({
      code: "custom",
      path: ["minEntries"],
      message: "minEntries must not exceed maxEntries",
    });
}

export function checkLengthBounds(value: Lengths, ctx: z.RefinementCtx) {
  if (
    value.minLength !== undefined &&
    value.maxLength !== undefined &&
    value.minLength > value.maxLength
  )
    ctx.addIssue({
      code: "custom",
      path: ["minLength"],
      message: "minLength must not exceed maxLength",
    });
}

export function checkNumericBounds(
  value: Bounds & { integer?: boolean },
  ctx: z.RefinementCtx,
) {
  if (
    typeof value.min === "number" &&
    typeof value.max === "number" &&
    value.min > value.max
  )
    ctx.addIssue({
      code: "custom",
      path: ["min"],
      message: "min must not exceed max",
    });
  if (value.integer === true)
    for (const key of ["min", "max"] as const)
      if (typeof value[key] === "number" && !Number.isInteger(value[key]))
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `${key} must be a whole number when integer = true`,
        });
}

/** The plain fields that hold text a respondent reads, never piped. */
const PLAIN_TEXT_FIELDS: ReadonlySet<string> = new Set(["prefix", "suffix"]);

/** HCL → IR for the shared fields and the plain fields an element lists. */
export function readTypedInputFields(
  kind: string,
  name: string,
  body: Record<string, unknown>,
  ctx: HclMapContext,
  plainFields: readonly string[],
  expressionFields: readonly string[] = [],
): Record<string, unknown> {
  if (body.prompt === undefined)
    throw new Error(`${kind} "${name}" requires prompt`);
  const out: Record<string, unknown> = {
    ...readInputFields(kind, name, body, ctx),
  };
  if (body.placeholder !== undefined && body.placeholder !== null)
    out.placeholder = ctx.readPlainText(body.placeholder, "placeholder");
  if (body.optOut !== undefined) out.optOut = readOptOut(body.optOut, ctx);
  if (body.messages !== undefined)
    out.messages = readMessages(body.messages, ctx);
  for (const key of plainFields)
    if (body[key] !== undefined)
      out[key] = PLAIN_TEXT_FIELDS.has(key)
        ? ctx.readPlainText(body[key], key)
        : key === "pattern"
          ? ctx.readPattern(body[key])
          : ctx.mapValue(body[key]);
  for (const key of expressionFields)
    if (body[key] !== undefined)
      out[key] = ctx.requireRuntimeExpression(body[key], key);
  return { ...out, ...ctx.readElementFields(body) };
}

/** HCL → IR for `optOut`: each label is content. */
export function readOptOut(raw: unknown, ctx: HclMapContext): unknown {
  if (!Array.isArray(raw)) return ctx.mapValue(raw);
  return raw.map((entry) => {
    if (!ctx.isObject(entry)) return ctx.mapValue(entry);
    return Object.fromEntries(
      Object.entries(entry).map(([key, value]) => [
        key,
        key === "label" ? ctx.readContent(value) : ctx.mapValue(value),
      ]),
    );
  });
}

/** Output members of every typed input; `value` is element-specific. */
export function typedInputMembers<R extends TypedInput>(
  value: OutputDefinition<R>,
  name: string,
) {
  return {
    value,
    optOut: {
      schema: ChoiceValueSchema.nullable(),
      description:
        "Value of the opt-out the respondent ticked, or null. When it is set, `value` is null.",
      example: `${name}.optOut`,
      type: (resource: R) =>
        unionType(
          ...(resource.optOut ?? []).map((entry) => valueTypeOf(entry.value)),
          "null",
        ),
    },
    prompt: promptOutput(name),
    answered: {
      schema: z.boolean(),
      description: "An answer or an opt-out was submitted.",
      example: `${name}.answered`,
    },
    presented: {
      schema: z.boolean(),
      description:
        "Execution presented this element; false also for an answer recorded by autoSet.",
      example: `${name}.presented`,
    },
    elapsedSeconds: {
      schema: z.number().nonnegative().nullable(),
      description:
        "Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted.",
      example: `${name}.elapsedSeconds`,
    },
  } satisfies Record<string, OutputDefinition<R>>;
}

/** The fields the shared checks read; each element's type is wider. */
export type TypedInput = {
  kind: string;
  name: string;
  optOut?: ReadonlyArray<{ value: string | number | boolean }>;
  default?: string;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  integer?: boolean;
  min?: unknown;
  max?: unknown;
  minEntries?: number;
  maxEntries?: number;
  precision?: string;
};

export type TypedInputShape =
  | { family: "text" }
  | { family: "number" }
  | { family: "date"; defaultPrecision: string }
  | { family: "textList" }
  | { family: "numberList" };

/** Element-specific checks that are not structural, after the shared input checks. */
export function verifyTypedInput(
  resource: TypedInput,
  ctx: VerifyContext,
  shape: TypedInputShape,
): void {
  verifyInputResourceCommon(
    resource as Parameters<typeof verifyInputResourceCommon>[0],
    ctx,
  );
  if (resource.pattern !== undefined) {
    const issue = portablePatternIssue(resource.pattern);
    if (issue)
      ctx.emit({ path: `${ctx.path}.pattern`, level: "low", reason: issue });
  }
  if (shape.family === "date") verifyDateBounds(resource, ctx, shape);
  verifyDefaultLimits(resource, ctx, shape);
}

const DATE_FORMS: Record<string, { pattern: RegExp; example: string }> = {
  year: { pattern: /^(\d{4})$/, example: "2024" },
  month: { pattern: /^(\d{4})-(\d{2})$/, example: "2024-05" },
  day: { pattern: /^(\d{4})-(\d{2})-(\d{2})$/, example: "2024-05-31" },
  hour: {
    pattern: /^(\d{4})-(\d{2})-(\d{2})T(\d{2})$/,
    example: "2024-05-31T13",
  },
  minute: {
    pattern: /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/,
    example: "2024-05-31T13:45",
  },
  second: {
    pattern: /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/,
    example: "2024-05-31T13:45:30",
  },
};
const TIME_FORMS: Record<string, { pattern: RegExp; example: string }> = {
  hour: { pattern: /^(\d{2})$/, example: "13" },
  minute: { pattern: /^(\d{2}):(\d{2})$/, example: "13:45" },
  second: { pattern: /^(\d{2}):(\d{2}):(\d{2})$/, example: "13:45:30" },
};

/**
 * Why `text` is not a `date` or `time` value at `precision`, or undefined.
 * Values are ISO 8601 without a time zone, written to exactly the precision.
 */
export function dateValueIssue(
  kind: "date" | "time",
  precision: string,
  text: string,
): string | undefined {
  const form = (kind === "date" ? DATE_FORMS : TIME_FORMS)[precision];
  if (!form) return undefined;
  const match = form.pattern.exec(text);
  if (!match)
    return `"${text}" is not a ${kind} at ${precision} precision; write it as "${form.example}"`;
  const parts = match.slice(1).map(Number);
  const [year, month, day] = kind === "date" ? parts : [];
  const [hour, minute, second] =
    kind === "date" ? parts.slice(3) : parts.slice(0);
  const daysInMonth =
    year !== undefined && month !== undefined
      ? new Date(Date.UTC(year, month, 0)).getUTCDate()
      : 31;
  if (
    (month !== undefined && (month < 1 || month > 12)) ||
    (day !== undefined && (day < 1 || day > daysInMonth)) ||
    (hour !== undefined && hour > 23) ||
    (minute !== undefined && minute > 59) ||
    (second !== undefined && second > 59)
  )
    return `"${text}" is not a valid ${kind}`;
  return undefined;
}

function literalString(expression: unknown): string | undefined {
  if (typeof expression !== "string") return undefined;
  const literal = literalExpressionValue(expression);
  return literal.known && typeof literal.value === "string"
    ? literal.value
    : undefined;
}

function verifyDateBounds(
  resource: TypedInput,
  ctx: VerifyContext,
  shape: Extract<TypedInputShape, { family: "date" }>,
): void {
  const kind = resource.kind as "date" | "time";
  const precision = resource.precision ?? shape.defaultPrecision;
  const bounds: Record<string, string> = {};
  for (const key of ["min", "max"] as const) {
    const text = literalString(resource[key]);
    if (text === undefined) continue;
    const issue = dateValueIssue(kind, precision, text);
    if (issue)
      ctx.emit({ path: `${ctx.path}.${key}`, level: "low", reason: issue });
    else bounds[key] = text;
  }
  if (bounds.min !== undefined && bounds.max !== undefined)
    if (bounds.min > bounds.max)
      ctx.emit({
        path: `${ctx.path}.min`,
        level: "low",
        reason: "min must not be later than max",
      });
}

/** A literal default must satisfy the element's own limits. */
function verifyDefaultLimits(
  resource: TypedInput,
  ctx: VerifyContext,
  shape: TypedInputShape,
): void {
  if (resource.default === undefined) return;
  const literal = literalExpressionValue(resource.default);
  if (!literal.known || literal.value === null) return;
  const emit = (reason: string) =>
    ctx.emit({ path: `${ctx.path}.default`, level: "low", reason });
  const list = shape.family === "textList" || shape.family === "numberList";
  const entries = list
    ? Array.isArray(literal.value)
      ? literal.value
      : []
    : [literal.value];
  if (list && Array.isArray(literal.value)) {
    const count = literal.value.length;
    const minEntries = resource.minEntries ?? 1;
    if (count > 0 && count < minEntries)
      emit(`default has ${count} entries; minEntries is ${minEntries}`);
    if (resource.maxEntries !== undefined && count > resource.maxEntries)
      emit(
        `default has ${count} entries; maxEntries is ${resource.maxEntries}`,
      );
  }
  for (const entry of entries) {
    if (typeof entry === "string") {
      if (
        (resource.minLength !== undefined &&
          entry.length < resource.minLength) ||
        (resource.maxLength !== undefined && entry.length > resource.maxLength)
      )
        emit(
          `default ${JSON.stringify(entry)} violates minLength or maxLength`,
        );
      if (
        resource.pattern !== undefined &&
        portablePatternIssue(resource.pattern) === undefined &&
        !new RegExp(`^(?:${resource.pattern})$`).test(entry)
      )
        emit(`default ${JSON.stringify(entry)} does not match pattern`);
      if (shape.family === "date") {
        const kind = resource.kind as "date" | "time";
        const issue = dateValueIssue(
          kind,
          resource.precision ?? shape.defaultPrecision,
          entry,
        );
        if (issue) emit(`default ${issue}`);
      }
    }
    // Whole numbers are checked by the value type (`integer`).
    if (
      typeof entry === "number" &&
      (shape.family === "number" || shape.family === "numberList") &&
      ((typeof resource.min === "number" && entry < resource.min) ||
        (typeof resource.max === "number" && entry > resource.max))
    )
      emit(`default ${entry} is outside min and max`);
  }
}

/** Expression output type of a number answer. */
export function numberType(resource: { integer?: boolean }): ValueType {
  return resource.integer === true ? "integer" : "number";
}

/** Date and time bounds may be literals or expressions. */
export const dateBoundField = () => expressionField("string").optional();
