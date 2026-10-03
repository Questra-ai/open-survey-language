import { arrayType } from "../expressions/value-types.ts";
import { choiceOutput } from "../shared/answer-types.ts";
/**
 * `compute` — derived binding. Evaluates an expression against the
 * surrounding scope, or derives coded values from choice-level predicates.
 * The result is bound to `<name>` and exposes `.value`.
 *
 * The resource is a discriminated union over `type` (the discriminator
 * lives at the resource root, mirroring HCL exactly):
 *
 *   - `string` / `number` / `integer` / `boolean` / `null` — primitive
 *     value computed from `expression`.
 *   - `array` — array value computed from `expression`; `items`
 *     optionally pins the element kind.
 *   - `single` / `multi` — coded derived values whose buckets are
 *     declared as root-level `choice {}` blocks (or a `choices`
 *     ChoiceSource), each with a `when` bucket predicate on the choice.
 */
import { z } from "zod";
import {
  ContestedAnnotationsSchema,
  type ContestedAnnotations,
} from "../shared/contested.ts";
import {
  ChoiceSourceSchema,
  type ChoiceSource,
} from "../shared/choice-source.ts";
import {
  ComputePrimitiveKindSchema,
  type ComputePrimitiveKind,
} from "../shared/compute-type.ts";
import type { DataType } from "../shared/data-type.ts";
import { expressionField, type Expression } from "../shared/expression.ts";
import type { FunctionValueType } from "../shared/function-value-type.ts";
import { type Identifier, IdentifierSchema } from "../shared/identifier.ts";
import {
  RESOURCE_TAG_FIELDS,
  type ResourceTags,
} from "../shared/resource-tags.ts";
import type { HclMapContext, ResourceKindSpec } from "./registry.ts";

const COMPUTE_RESOURCE_TAG_FIELDS = {
  section: RESOURCE_TAG_FIELDS.section,
  page: RESOURCE_TAG_FIELDS.page,
  source: RESOURCE_TAG_FIELDS.source,
  label: RESOURCE_TAG_FIELDS.label,
};
type ComputeResourceTags = Omit<ResourceTags, "when">;

// Common fields every compute carries regardless of `type`.
const COMPUTE_COMMON_FIELDS = {
  kind: z.literal("compute"),
  name: IdentifierSchema,
  contested: ContestedAnnotationsSchema,
  ...COMPUTE_RESOURCE_TAG_FIELDS,
};

const PrimitiveComputeSchema = z.object({
  ...COMPUTE_COMMON_FIELDS,
  type: z.enum(["string", "number", "integer", "boolean", "null"]),
  expression: expressionField("resourceValue"),
});

const ArrayComputeSchema = z.object({
  ...COMPUTE_COMMON_FIELDS,
  type: z.literal("array"),
  items: ComputePrimitiveKindSchema.optional(),
  expression: expressionField("resourceValue"),
});

const SingleComputeSchema = z.object({
  ...COMPUTE_COMMON_FIELDS,
  type: z.literal("single"),
  choices: ChoiceSourceSchema,
});

const MultiComputeSchema = z.object({
  ...COMPUTE_COMMON_FIELDS,
  type: z.literal("multi"),
  choices: ChoiceSourceSchema,
});

export const ComputeResourceSchema = z
  .discriminatedUnion("type", [
    PrimitiveComputeSchema,
    ArrayComputeSchema,
    SingleComputeSchema,
    MultiComputeSchema,
  ])
  .superRefine((resource, ctx) => {
    if (resource.type === "single" || resource.type === "multi") {
      if (!hasSelectedChoiceExpression(resource.choices)) {
        ctx.addIssue({
          code: "custom",
          path: ["choices"],
          message:
            "choice-backed compute must declare a `when` predicate on every `choice {}` block",
        });
      }
    }
  });

type ComputeCommon = {
  kind: "compute";
  name: Identifier;
  contested?: ContestedAnnotations;
} & ComputeResourceTags;

export type ComputeResource =
  | (ComputeCommon & {
      type: "string" | "number" | "integer" | "boolean" | "null";
      expression: Expression;
    })
  | (ComputeCommon & {
      type: "array";
      items?: ComputePrimitiveKind;
      expression: Expression;
    })
  | (ComputeCommon & { type: "single"; choices: ChoiceSource })
  | (ComputeCommon & { type: "multi"; choices: ChoiceSource });

export const computeKind: ResourceKindSpec<ComputeResource> = {
  kind: "compute",
  schema: ComputeResourceSchema as unknown as z.ZodType<ComputeResource>,
  description:
    "Derived binding. `expression` evaluates against scope; the result is bound to `<name>`.",
  authoring: "named",
  exposes: { presented: false, value: true, answered: false },
  outputType(resource, member, ctx) {
    if (resource.type === "single" || resource.type === "multi")
      return choiceOutput(
        resource.choices,
        resource.type === "multi",
        member,
        ctx,
      );
    if (member === "value") {
      if (resource.type !== "array") return resource.type;
      if (resource.items) return arrayType(resource.items);
      const inferred = ctx.expression(resource.expression);
      return typeof inferred === "object" && inferred.type === "array"
        ? inferred
        : arrayType("any");
    }
  },
  fromHcl(label, body, ctx) {
    if (body["when"] !== undefined) {
      throw new Error(
        `compute "${label}" cannot declare root \`when\`; computed properties are derived bindings, not presented resources`,
      );
    }
    const type = readComputeType(body["type"], label);
    const expression = ctx.unwrapRuntimeExpression(
      body["expression"],
      "expression",
    );

    const common = {
      kind: "compute" as const,
      name: label!,
      ...readComputeResourceTags(body, ctx),
      ...ctx.readContested(body),
    };

    if (type === "single" || type === "multi") {
      if (expression !== undefined) {
        throw new Error(
          `compute "${label}" with type "${type}" must use choice-level \`when\` predicates instead of root \`expression\``,
        );
      }
      const choices = readComputeChoices(body, ctx, label, type);
      if (!hasSelectedChoiceExpression(choices)) {
        throw new Error(
          `compute "${label}" with type "${type}" must declare choice-level \`when\` predicates`,
        );
      }
      return { ...common, type, choices };
    }

    if (expression === undefined) {
      throw new Error(
        `compute "${label}" with type "${type}" must declare \`expression\``,
      );
    }

    if (type === "array") {
      const items =
        body["items"] !== undefined
          ? normalizePrimitiveKind(ctx.stripInterp(body["items"]) as string)
          : undefined;
      return {
        ...common,
        type,
        ...(items !== undefined ? { items } : {}),
        expression,
      };
    }

    return { ...common, type, expression };
  },
  verify(resource, ctx) {
    if (resource.type !== "single" && resource.type !== "multi") {
      if (resource.expression !== undefined) {
        ctx.checkExpressionScope(
          resource.expression,
          `${ctx.path}.expression`,
          undefined,
          computeHostFunctionType(resource),
        );
      }
    } else {
      ctx.visitDataType(
        computeToDataType(resource),
        `${ctx.path}.type`,
        resource.name,
        "when",
      );
    }
    ctx.scope.declared.set(resource.name, "compute");
  },
};

function readComputeResourceTags(
  body: Record<string, unknown>,
  ctx: HclMapContext,
): ComputeResourceTags {
  const tags = ctx.readResourceTags(body);
  return {
    ...(tags.section !== undefined ? { section: tags.section } : {}),
    ...(tags.page !== undefined ? { page: tags.page } : {}),
    ...(tags.label !== undefined ? { label: tags.label } : {}),
  };
}

type ComputeKindStr = ComputeResource["type"];

function readComputeType(
  raw: unknown,
  label: string | undefined,
): ComputeKindStr {
  if (typeof raw !== "string") {
    throw new Error(
      `compute "${label}".type must be a string (one of: string, number, integer, boolean, null, array, single, multi)`,
    );
  }
  return normalizeComputeKind(raw);
}

function readComputeChoices(
  body: Record<string, unknown>,
  ctx: HclMapContext,
  label: string | undefined,
  kind: "single" | "multi",
): ChoiceSource {
  const choiceBlocks = body["choice"];
  if (Array.isArray(choiceBlocks) && choiceBlocks.length > 0) {
    return {
      kind: "static",
      choices: choiceBlocks.map((choice) =>
        ctx.mapComputeChoice(normalizeComputeChoiceLabel(choice, ctx)),
      ),
    };
  }

  if (body["choices"] !== undefined) {
    return readComputeChoiceSource(body["choices"], ctx, label);
  }

  throw new Error(
    `compute "${label}" with type "${kind}" must declare \`choice {}\` blocks or a \`choices\` source`,
  );
}

function normalizeComputeKind(raw: string): ComputeKindStr {
  if (raw === "text") return "string";
  if (raw === "oneOf") return "single";
  if (raw === "manyOf") return "multi";
  if (raw === "scalar") {
    throw new Error(
      'compute.type does not accept "scalar"; use the underlying scalar kind directly (e.g. type = "text")',
    );
  }
  if (
    raw === "string" ||
    raw === "number" ||
    raw === "integer" ||
    raw === "boolean" ||
    raw === "null" ||
    raw === "array" ||
    raw === "single" ||
    raw === "multi"
  ) {
    return raw;
  }
  throw new Error(`Unknown compute.type: ${raw}`);
}

function normalizePrimitiveKind(raw: string): ComputePrimitiveKind {
  if (raw === "text") return "string";
  const parsed = ComputePrimitiveKindSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Unknown compute array item type: ${raw}`);
  }
  return parsed.data;
}

function readComputeChoiceSource(
  raw: unknown,
  ctx: HclMapContext,
  label: string | undefined,
): ChoiceSource {
  if (ctx.isObject(raw)) {
    const kind = ctx.stripInterp(raw["kind"]);
    if (kind === "static" && Array.isArray(raw["choices"])) {
      return {
        kind: "static",
        choices: raw["choices"].map((choice) =>
          ctx.mapComputeChoice(normalizeComputeChoiceLabel(choice, ctx)),
        ),
      };
    }
    return ctx.mapChoiceSource(raw);
  }
  if (Array.isArray(raw)) {
    return {
      kind: "static",
      choices: raw.map((choice) =>
        ctx.mapComputeChoice(normalizeComputeChoiceLabel(choice, ctx)),
      ),
    };
  }
  throw new Error(
    `compute "${label}" choices must be a static list or ChoiceSource object`,
  );
}

function normalizeComputeChoiceLabel(
  choice: unknown,
  ctx: HclMapContext,
): unknown {
  if (!ctx.isObject(choice)) return choice;
  const description = choice["description"];
  const value = choice["value"];
  return {
    ...choice,
    ...(choice["label"] === undefined
      ? { label: description ?? String(ctx.stripInterp(value) ?? "") }
      : {}),
  };
}

function hasSelectedChoiceExpression(choices: ChoiceSource): boolean {
  return (
    choices.kind === "static" &&
    choices.choices.length > 0 &&
    choices.choices.every((choice) => choice.when !== undefined)
  );
}

function computeToDataType(
  resource: Extract<ComputeResource, { type: "single" | "multi" }>,
): DataType {
  if (resource.type === "single") {
    return { kind: "oneOf", choices: resource.choices };
  }
  return { kind: "manyOf", choices: resource.choices };
}

/** Map a primitive/array compute host type for user-function return checks. */
function computeHostFunctionType(
  resource: Exclude<ComputeResource, { type: "single" | "multi" }>,
): FunctionValueType {
  if (resource.type === "array") {
    return {
      type: "array",
      items: resource.items ?? "any",
    };
  }
  return resource.type;
}
