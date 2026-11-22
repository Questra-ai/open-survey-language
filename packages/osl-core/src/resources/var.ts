import { arrayType } from "../expressions/value-types.ts";
import { choiceOutput } from "../shared/answer-types.ts";
/**
 * `var` — derived binding. Evaluates an expression against the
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
  ChoiceSourceSchema,
  type ChoiceSource,
} from "../shared/choice-source.ts";
import {
  VarPrimitiveKindSchema,
  type VarPrimitiveKind,
} from "../shared/var-type.ts";
import type { DataType } from "../shared/data-type.ts";
import { expressionField, type Expression } from "../shared/expression.ts";
import type { FunctionValueType } from "../shared/function-value-type.ts";
import { type Identifier, IdentifierSchema } from "../shared/identifier.ts";
import {
  RESOURCE_TAG_FIELDS,
  type ResourceTags,
} from "../shared/resource-tags.ts";
import type { HclMapContext, ResourceKindSpec } from "./registry.ts";

const VAR_RESOURCE_TAG_FIELDS = {
  page: RESOURCE_TAG_FIELDS.page,
  tags: RESOURCE_TAG_FIELDS.tags,
  annotations: RESOURCE_TAG_FIELDS.annotations,
  translations: RESOURCE_TAG_FIELDS.translations,
};
type VarResourceTags = Omit<ResourceTags, "when">;

// Common fields every var carries regardless of `type`.
const VAR_COMMON_FIELDS = {
  kind: z.literal("var"),
  name: IdentifierSchema,
  ...VAR_RESOURCE_TAG_FIELDS,
};

const PrimitiveVarSchema = z.object({
  ...VAR_COMMON_FIELDS,
  type: z.enum(["string", "number", "integer", "boolean", "null"]),
  expression: expressionField("resourceValue"),
});

const ArrayVarSchema = z.object({
  ...VAR_COMMON_FIELDS,
  type: z.literal("array"),
  items: VarPrimitiveKindSchema.optional(),
  expression: expressionField("resourceValue"),
});

const SingleVarSchema = z.object({
  ...VAR_COMMON_FIELDS,
  type: z.literal("single"),
  choices: ChoiceSourceSchema,
});

const MultiVarSchema = z.object({
  ...VAR_COMMON_FIELDS,
  type: z.literal("multi"),
  choices: ChoiceSourceSchema,
});

export const VarResourceSchema = z
  .discriminatedUnion("type", [
    PrimitiveVarSchema,
    ArrayVarSchema,
    SingleVarSchema,
    MultiVarSchema,
  ])
  .superRefine((resource, ctx) => {
    if (resource.type === "single" || resource.type === "multi") {
      if (!hasSelectedChoiceExpression(resource.choices)) {
        ctx.addIssue({
          code: "custom",
          path: ["choices"],
          message:
            "choice-backed var must declare a `when` predicate on every `choice {}` block",
        });
      }
    }
  });

type VarCommon = {
  kind: "var";
  name: Identifier;
} & VarResourceTags;

export type VarResource =
  | (VarCommon & {
      type: "string" | "number" | "integer" | "boolean" | "null";
      expression: Expression;
    })
  | (VarCommon & {
      type: "array";
      items?: VarPrimitiveKind;
      expression: Expression;
    })
  | (VarCommon & { type: "single"; choices: ChoiceSource })
  | (VarCommon & { type: "multi"; choices: ChoiceSource });

export const varKind: ResourceKindSpec<VarResource> = {
  kind: "var",
  schema: VarResourceSchema as unknown as z.ZodType<VarResource>,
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
        `var "${label}" cannot declare root \`when\`; computed properties are derived bindings, not presented resources`,
      );
    }
    const type = readVarType(body["type"], label);
    const expression = ctx.unwrapRuntimeExpression(
      body["expression"],
      "expression",
    );

    const common = {
      kind: "var" as const,
      name: label!,
      ...readVarResourceTags(body, ctx),
    };

    if (type === "single" || type === "multi") {
      if (expression !== undefined) {
        throw new Error(
          `var "${label}" with type "${type}" must use choice-level \`when\` predicates instead of root \`expression\``,
        );
      }
      const choices = readVarChoices(body, ctx, label, type);
      if (!hasSelectedChoiceExpression(choices)) {
        throw new Error(
          `var "${label}" with type "${type}" must declare choice-level \`when\` predicates`,
        );
      }
      return { ...common, type, choices };
    }

    if (expression === undefined) {
      throw new Error(
        `var "${label}" with type "${type}" must declare \`expression\``,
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
          varHostFunctionType(resource),
        );
      }
    } else {
      ctx.visitDataType(
        varToDataType(resource),
        `${ctx.path}.type`,
        resource.name,
        "when",
      );
    }
    ctx.scope.declared.set(resource.name, "var");
  },
};

function readVarResourceTags(
  body: Record<string, unknown>,
  ctx: HclMapContext,
): VarResourceTags {
  const tags = ctx.readResourceTags(body);
  return {
    ...(tags.page !== undefined ? { page: tags.page } : {}),
    ...(tags.tags !== undefined ? { tags: tags.tags } : {}),
  };
}

type VarKindStr = VarResource["type"];

function readVarType(raw: unknown, label: string | undefined): VarKindStr {
  if (typeof raw !== "string") {
    throw new Error(
      `var "${label}".type must be a string (one of: string, number, integer, boolean, null, array, single, multi)`,
    );
  }
  return normalizeVarKind(raw);
}

function readVarChoices(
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
        ctx.mapVarChoice(normalizeVarChoiceLabel(choice, ctx)),
      ),
    };
  }

  if (body["choices"] !== undefined) {
    return readVarChoiceSource(body["choices"], ctx, label);
  }

  throw new Error(
    `var "${label}" with type "${kind}" must declare \`choice {}\` blocks or a \`choices\` source`,
  );
}

function normalizeVarKind(raw: string): VarKindStr {
  if (raw === "text") return "string";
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
  throw new Error(`Unknown var.type: ${raw}`);
}

function normalizePrimitiveKind(raw: string): VarPrimitiveKind {
  if (raw === "text") return "string";
  const parsed = VarPrimitiveKindSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Unknown var array item type: ${raw}`);
  }
  return parsed.data;
}

function readVarChoiceSource(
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
          ctx.mapVarChoice(normalizeVarChoiceLabel(choice, ctx)),
        ),
      };
    }
    return ctx.mapChoiceSource(raw);
  }
  if (Array.isArray(raw)) {
    return {
      kind: "static",
      choices: raw.map((choice) =>
        ctx.mapVarChoice(normalizeVarChoiceLabel(choice, ctx)),
      ),
    };
  }
  throw new Error(
    `var "${label}" choices must be a static list or ChoiceSource object`,
  );
}

function normalizeVarChoiceLabel(choice: unknown, ctx: HclMapContext): unknown {
  if (!ctx.isObject(choice)) return choice;
  const { description, ...rest } = choice;
  const value = choice["value"];
  return {
    ...rest,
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

function varToDataType(
  resource: Extract<VarResource, { type: "single" | "multi" }>,
): DataType {
  if (resource.type === "single") {
    return { kind: "radio", choices: resource.choices };
  }
  return { kind: "checkbox", choices: resource.choices };
}

/** Map a primitive/array var host type for user-function return checks. */
function varHostFunctionType(
  resource: Exclude<VarResource, { type: "single" | "multi" }>,
): FunctionValueType {
  if (resource.type === "array") {
    return {
      type: "array",
      items: resource.items ?? "any",
    };
  }
  return resource.type;
}
