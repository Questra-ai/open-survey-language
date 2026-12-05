/**
 * `custom` — something a questionnaire asks for that no OSL element can
 * describe. It gives the thing a name, a place in the order, wording, and
 * data that later logic can read.
 *
 *     custom "Q5" {
 *       prompt    = "Click on up to three products that catch your eye."
 *       component = "acme/heatmap-click"
 *       props = {
 *         image     = file("shelf.png").url
 *         maxClicks = 3
 *       }
 *       outputs = {
 *         count   = { type = "integer", minimum = 0, maximum = 3 }
 *         regions = { type = "array", items = { type = "string" } }
 *       }
 *     }
 *
 * `component` names something OSL does not know; the host that renders the
 * survey does. `props` are what the component is given: expressions, never
 * translated. `outputs` declare what it records as JSON Schema, limited to
 * the keywords in `OUTPUT_SCHEMA_KEYWORDS`; the verifier checks that subset
 * and maps each output to an expression type, so later logic is checked
 * against what the component declares. Reading an output that is not
 * declared is an error.
 */
import { z } from "zod";
import { ConfirmationSchema } from "../shared/confirmation.ts";
import { ConstraintSchema } from "../shared/constraint.ts";
import { ContentSchema } from "../shared/content.ts";
import { ELEMENT_FIELDS } from "../shared/element-fields.ts";
import { expressionField } from "../shared/expression.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import {
  arrayType,
  unanswered,
  type ValueType,
} from "../expressions/value-types.ts";
import { defineResource } from "./definition.ts";
import type { HclMapContext, ResourceKindSpec } from "./registry.ts";
import { messagesSchema, readMessages } from "./typed-input.ts";

/** A JSON value, as an output schema is written. */
type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

const JsonValueSchema: z.ZodType<JsonValue> = z
  .lazy(() =>
    z.union([
      z.string(),
      z.number(),
      z.boolean(),
      z.null(),
      z.array(JsonValueSchema),
      z.record(z.string(), JsonValueSchema),
    ]),
  )
  .meta({ id: "JsonValue", description: "A JSON value." });

/** The JSON Schema types an output may declare. */
export const OUTPUT_SCHEMA_TYPES = [
  "string",
  "integer",
  "number",
  "boolean",
  "array",
  "object",
] as const;
type OutputSchemaType = (typeof OUTPUT_SCHEMA_TYPES)[number];

/**
 * The JSON Schema keywords an output schema may use, each with the types it
 * applies to. Any other keyword is an error, and so is a keyword on a type it
 * does not apply to.
 */
export const OUTPUT_SCHEMA_KEYWORDS: Readonly<
  Record<string, readonly OutputSchemaType[]>
> = {
  type: OUTPUT_SCHEMA_TYPES,
  properties: ["object"],
  required: ["object"],
  items: ["array"],
  enum: ["string", "integer", "number"],
  minimum: ["integer", "number"],
  maximum: ["integer", "number"],
  minItems: ["array"],
  maxItems: ["array"],
  minLength: ["string"],
  maxLength: ["string"],
};

/** Members every `custom` has, beside its declared outputs. */
const RESERVED_OUTPUT_NAMES = [
  "answered",
  "presented",
  "elapsedSeconds",
] as const;

/** @public */
export const CustomOutputSchemaSchema = z
  .record(z.string(), JsonValueSchema)
  .meta({
    id: "CustomOutputSchema",
    description:
      "JSON Schema for one output, limited to the keywords type, properties, required, items, enum, minimum, maximum, minItems, maxItems, minLength and maxLength, and the types string, integer, number, boolean, array and object. The verifier checks the subset.",
  });

/** @public */
export const CustomResourceSchema = z
  .object({
    kind: z.literal("custom"),
    name: IdentifierSchema,
    /** The component to render. OSL does not know it; the host does. */
    component: z
      .string()
      .regex(/^\S+$/, "component must be a name without spaces"),
    /** What the component is given: expressions, never translated. */
    props: z.record(IdentifierSchema, expressionField("any")).optional(),
    /** What the component records: output name → JSON Schema. */
    outputs: z
      .record(IdentifierSchema, CustomOutputSchemaSchema)
      .refine((outputs) => Object.keys(outputs).length > 0, {
        message: "custom outputs must declare at least one output",
      }),
    prompt: ContentSchema.refine(
      (text) => text.trim().length > 0,
      "custom.prompt must contain nonempty content",
    ).optional(),
    instructions: ContentSchema.optional(),
    validation: z.array(ConstraintSchema).optional(),
    confirmation: z.array(ConfirmationSchema).optional(),
    optional: z.boolean().optional(),
    /** A custom element can fail only by being left unanswered. */
    messages: messagesSchema(["required"]).optional(),
    ...ELEMENT_FIELDS,
  })
  .superRefine((resource, ctx) => {
    for (const name of RESERVED_OUTPUT_NAMES)
      if (Object.hasOwn(resource.outputs, name))
        ctx.addIssue({
          code: "custom",
          path: ["outputs", name],
          message: `an output cannot be named "${name}": every custom element has \`.${name}\``,
        });
  });

/** @public */
export type CustomResource = z.infer<typeof CustomResourceSchema>;

/** One problem with an output schema, at a path below `outputs`. */
export type OutputSchemaIssue = {
  /** Keys below `outputs`, outermost first: `["count", "minimum"]`. */
  keys: string[];
  reason: string;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isCount = (value: unknown) =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

function list(words: readonly string[], last = "or"): string {
  return words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} ${last} ${words.at(-1)}`;
}

const VALUE_CHECKS: Record<
  "string" | "integer" | "number",
  { test: (value: unknown) => boolean; noun: string }
> = {
  string: { test: (v) => typeof v === "string", noun: "a string" },
  integer: {
    test: (v) => typeof v === "number" && Number.isInteger(v),
    noun: "a whole number",
  },
  number: { test: (v) => typeof v === "number", noun: "a number" },
};

/**
 * Every way an output schema leaves the subset `custom` accepts. Each issue
 * sits at the keyword (or the output) it concerns.
 * @public
 */
export function outputSchemaIssues(
  schema: unknown,
  keys: string[] = [],
): OutputSchemaIssue[] {
  const issues: OutputSchemaIssue[] = [];
  const at = (reason: string, ...more: string[]) =>
    issues.push({ keys: [...keys, ...more], reason });
  if (!isObject(schema)) {
    at('an output schema must be an object such as `{ type = "string" }`');
    return issues;
  }
  const type = schema.type;
  if (type === undefined)
    at(`an output schema needs a type: ${list(OUTPUT_SCHEMA_TYPES)}`);
  else if (
    typeof type !== "string" ||
    !(OUTPUT_SCHEMA_TYPES as readonly string[]).includes(type)
  )
    at(`type must be ${list(OUTPUT_SCHEMA_TYPES)}`, "type");
  const known =
    typeof type === "string" &&
    (OUTPUT_SCHEMA_TYPES as readonly string[]).includes(type)
      ? (type as OutputSchemaType)
      : undefined;

  for (const [keyword, value] of Object.entries(schema)) {
    const applies = Object.hasOwn(OUTPUT_SCHEMA_KEYWORDS, keyword)
      ? OUTPUT_SCHEMA_KEYWORDS[keyword]!
      : undefined;
    if (!applies) {
      at(
        `"${keyword}" is not a keyword an output schema may use; use ${list(Object.keys(OUTPUT_SCHEMA_KEYWORDS))}`,
        keyword,
      );
      continue;
    }
    if (known && !applies.includes(known)) {
      at(
        `${keyword} applies only to ${list(applies)} schemas, not ${known}`,
        keyword,
      );
      continue;
    }
    switch (keyword) {
      case "minimum":
      case "maximum":
        if (typeof value !== "number")
          at(`${keyword} must be a number`, keyword);
        break;
      case "minLength":
      case "maxLength":
      case "minItems":
      case "maxItems":
        if (!isCount(value))
          at(`${keyword} must be a whole number of at least 0`, keyword);
        break;
      case "enum":
        if (!Array.isArray(value) || value.length === 0)
          at("enum must be a nonempty list of values", keyword);
        else {
          const seen = new Set<string>();
          for (const entry of value) {
            const check = known
              ? VALUE_CHECKS[known as keyof typeof VALUE_CHECKS]
              : undefined;
            if (check && !check.test(entry))
              at(
                `enum value ${JSON.stringify(entry)} is not ${check.noun}`,
                keyword,
              );
            const key = JSON.stringify(entry);
            if (seen.has(key)) at(`enum lists ${key} more than once`, keyword);
            seen.add(key);
          }
        }
        break;
      case "items":
        issues.push(...outputSchemaIssues(value, [...keys, "items"]));
        break;
      case "properties":
        if (!isObject(value))
          at("properties must map each property name to its schema", keyword);
        else
          for (const [name, property] of Object.entries(value)) {
            if (name.length === 0)
              at("a property name cannot be empty", keyword);
            issues.push(
              ...outputSchemaIssues(property, [...keys, "properties", name]),
            );
          }
        break;
      case "required": {
        const declared = isObject(schema.properties) ? schema.properties : {};
        if (
          !Array.isArray(value) ||
          !value.every((name) => typeof name === "string")
        ) {
          at("required must be a list of property names", keyword);
          break;
        }
        const seen = new Set<string>();
        for (const name of value as string[]) {
          if (!Object.hasOwn(declared, name))
            at(
              `required names "${name}", which properties does not declare`,
              keyword,
            );
          if (seen.has(name))
            at(`required lists "${name}" more than once`, keyword);
          seen.add(name);
        }
        break;
      }
    }
  }
  for (const [low, high] of [
    ["minimum", "maximum"],
    ["minLength", "maxLength"],
    ["minItems", "maxItems"],
  ] as const)
    if (
      typeof schema[low] === "number" &&
      typeof schema[high] === "number" &&
      (schema[low] as number) > (schema[high] as number)
    )
      at(`${low} must not exceed ${high}`, low);
  return issues;
}

/**
 * The expression type of a value matching an output schema: `string`,
 * `integer`, `number` or `boolean`; an array of its `items` (unknown when they are not
 * declared); an object of its declared `properties`, open to others as JSON
 * Schema is. A schema outside the subset is unknown.
 * @public
 */
export function outputSchemaValueType(schema: unknown): ValueType {
  if (!isObject(schema)) return "any";
  switch (schema.type) {
    case "string":
    case "integer":
    case "number":
    case "boolean":
      return schema.type;
    case "array":
      return arrayType(
        schema.items === undefined
          ? "any"
          : outputSchemaValueType(schema.items),
      );
    case "object": {
      const properties = isObject(schema.properties) ? schema.properties : {};
      const required = Array.isArray(schema.required) ? schema.required : [];
      return {
        type: "object",
        fields: Object.fromEntries(
          Object.entries(properties).map(([name, property]) => [
            name,
            outputSchemaValueType(property),
          ]),
        ),
        optional: Object.keys(properties).filter(
          (name) => !required.includes(name),
        ),
        open: true,
      };
    }
    default:
      return "any";
  }
}

/** Whether `<custom>.<member>` reads one of the element's declared outputs. */
export function isCustomOutput(
  resource: Pick<CustomResource, "outputs">,
  member: string,
): boolean {
  return Object.hasOwn(resource.outputs, member);
}

/**
 * One JSON Schema for everything a `custom` element returns, for a host to
 * hand to an off-the-shelf validator: an object with exactly the declared
 * outputs, each required and each matching its own schema. The keywords the
 * subset allows mean the same in every current JSON Schema draft, so the
 * schema names none. `validation` rules are checked separately.
 * @public
 */
export function customOutputsJsonSchema(
  resource: Pick<CustomResource, "outputs">,
): Record<string, unknown> {
  return {
    type: "object",
    properties: structuredClone(resource.outputs),
    required: Object.keys(resource.outputs),
    additionalProperties: false,
  };
}

const members = {
  answered: {
    schema: z.boolean(),
    description:
      "The component returned its outputs and they were accepted: each matched its schema and every `validation` rule held.",
    example: "Q5.answered",
  },
  presented: {
    schema: z.boolean(),
    description:
      "Execution presented this element: it was reached and its `when` held.",
    example: "Q5.presented",
  },
  elapsedSeconds: {
    schema: z.number().nonnegative().nullable(),
    description:
      "Seconds spent on the screen showing this element from render to submission across visits; null when the element was not presented or its screen has not been submitted.",
    example: "Q5.elapsedSeconds",
  },
};

const definition = defineResource<CustomResource>({
  kind: "custom",
  schema: CustomResourceSchema,
  description:
    "Something no other element describes: a `component` the host renders, given `props` (expressions) and recording the `outputs` it declares as JSON Schema. Later logic reads each declared output by name; reading any other is an error.",
  authoring: "named",
  members,
  fromHcl(label, body, ctx) {
    const name = label!;
    if (body.component === undefined)
      throw new Error(`custom "${name}" requires component`);
    if (body.outputs === undefined)
      throw new Error(`custom "${name}" requires outputs`);
    const prompt = ctx.readContent(body.prompt);
    const instructions = ctx.readContent(body.instructions);
    const optional = ctx.stripInterp(body.optional);
    return {
      kind: "custom",
      name,
      component: ctx.stripInterp(body.component),
      ...(prompt !== undefined ? { prompt } : {}),
      ...(instructions !== undefined ? { instructions } : {}),
      ...(body.props !== undefined
        ? { props: readProps(name, body.props, ctx) }
        : {}),
      outputs: ctx.mapValue(body.outputs),
      ...(body.validation !== undefined
        ? { validation: readValidation(name, body.validation, ctx) }
        : {}),
      ...(body.confirmation !== undefined
        ? { confirmation: readConfirmation(name, body.confirmation, ctx) }
        : {}),
      // Required is the default: only an explicit `optional = true` is kept.
      ...(optional !== undefined && optional !== false ? { optional } : {}),
      ...(body.messages !== undefined
        ? { messages: readMessages(body.messages, ctx) }
        : {}),
      ...ctx.readElementFields(body),
    } as CustomResource;
  },
  verify(resource, ctx) {
    // Validation rules read the proposed outputs through the element's name.
    ctx.scope.declared.set(resource.name, "custom");
    for (const [i] of (resource.validation ?? []).entries())
      ctx.visit(`${ctx.path}.validation[${i}]`);
    for (const [i] of (resource.confirmation ?? []).entries())
      ctx.visit(`${ctx.path}.confirmation[${i}]`);
    for (const [name, schema] of Object.entries(resource.outputs))
      for (const issue of outputSchemaIssues(schema, [name]))
        ctx.emit({
          path: `${ctx.path}.outputs${issue.keys.map((key) => `[${JSON.stringify(key)}]`).join("")}`,
          level: "low",
          reason: issue.reason,
        });
  },
});

export const customKind: ResourceKindSpec<CustomResource> = {
  ...definition,
  kind: "custom",
  // Each declared output is a member of its own: `<custom>.<output>`, null
  // until the element is answered.
  outputType(resource, member, context) {
    if (isCustomOutput(resource, member))
      return unanswered(outputSchemaValueType(resource.outputs[member]));
    return definition.outputType?.(resource, member, context);
  },
};

function readProps(
  name: string,
  raw: unknown,
  ctx: HclMapContext,
): Record<string, string> {
  if (!ctx.isObject(raw))
    throw new Error(
      `custom "${name}" props must be an object \`{ name = expression, … }\``,
    );
  return Object.fromEntries(
    Object.entries(raw).map(([key, value]) => [
      key,
      ctx.requireRuntimeExpression(value, `props.${key}`),
    ]),
  );
}

function readValidation(name: string, raw: unknown, ctx: HclMapContext) {
  if (!Array.isArray(raw))
    throw new Error(
      `custom "${name}" validation must be a list of \`{ expression, message }\` rules`,
    );
  return ctx.asValidation(raw) ?? [];
}

function readConfirmation(name: string, raw: unknown, ctx: HclMapContext) {
  if (!Array.isArray(raw))
    throw new Error(
      `custom "${name}" confirmation must be a list of \`{ when, message }\` rules`,
    );
  return ctx.asConfirmation(raw) ?? [];
}
