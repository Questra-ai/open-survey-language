import { unanswered } from "../expressions/value-types.ts";
import { choiceOutput, scalarType } from "../shared/answer-types.ts";
import { z } from "zod";
import {
  ChoiceSourceSchema,
  type ChoiceSource,
} from "../shared/choice-source.ts";
import {
  type DataType,
  ScalarKindSchema,
  type ScalarKind,
} from "../shared/data-type.ts";
import { expressionField, type Expression } from "../shared/expression.ts";
import {
  ExternalSourceSchema,
  type ExternalSource,
} from "../shared/external-source.ts";
import { type Identifier, IdentifierSchema } from "../shared/identifier.ts";
import {
  RESOURCE_TAG_FIELDS,
  type ResourceTags,
} from "../shared/resource-tags.ts";
import type { HclMapContext, ResourceKindSpec } from "./registry.ts";

const RECEIVE_COMMON_FIELDS = {
  kind: z.literal("param"),
  name: IdentifierSchema,
  from: ExternalSourceSchema,
  default: expressionField("resourceValue").optional(),
  ...RESOURCE_TAG_FIELDS,
};

const PrimitiveParamSchema = z.object({
  ...RECEIVE_COMMON_FIELDS,
  type: ScalarKindSchema,
});

const SingleParamSchema = z.object({
  ...RECEIVE_COMMON_FIELDS,
  type: z.literal("single"),
  choices: ChoiceSourceSchema,
});

const MultiParamSchema = z.object({
  ...RECEIVE_COMMON_FIELDS,
  type: z.literal("multi"),
  choices: ChoiceSourceSchema,
});

export const ParamResourceSchema = z.discriminatedUnion("type", [
  PrimitiveParamSchema,
  SingleParamSchema,
  MultiParamSchema,
]);

type ParamCommon = {
  kind: "param";
  name: Identifier;
  from: ExternalSource;
  default?: Expression;
} & ResourceTags;

export type ParamResource =
  | (ParamCommon & { type: ScalarKind })
  | (ParamCommon & { type: "single"; choices: ChoiceSource })
  | (ParamCommon & { type: "multi"; choices: ChoiceSource });

export const paramKind: ResourceKindSpec<ParamResource> = {
  kind: "param",
  schema: ParamResourceSchema as unknown as z.ZodType<ParamResource>,
  description:
    "External binding. Pulls a value from a URL param, sample-source field, or constant.",
  authoring: "named",
  exposes: { presented: true, value: true, answered: true },
  outputType(resource, member, ctx) {
    if (resource.type === "single" || resource.type === "multi")
      return choiceOutput(
        resource.choices,
        resource.type === "multi",
        member,
        ctx,
      );
    if (member === "value") return unanswered(scalarType(resource.type));
  },
  fromHcl(label, body, ctx) {
    const dflt = ctx.unwrapRuntimeExpression(body["default"], "default");
    const type = readParamType(body["type"], label);

    const common: ParamCommon = {
      kind: "param",
      name: label!,
      from: ctx.mapExternalSource(body["from"]),
      ...(dflt !== undefined ? { default: dflt } : {}),
      ...ctx.readResourceTags(body),
    };

    if (type === "single" || type === "multi") {
      const choices = readParamChoices(body, ctx, label, type);
      return { ...common, type, choices };
    }
    return { ...common, type };
  },
  verify(resource, ctx) {
    if (resource.when !== undefined) {
      ctx.checkExpressionScope(resource.when, `${ctx.path}.when`);
    }
    if (resource.default !== undefined) {
      ctx.checkExpressionScope(resource.default, `${ctx.path}.default`);
    }
    if (resource.type === "single" || resource.type === "multi") {
      ctx.visitDataType(paramToDataType(resource), `${ctx.path}.type`);
    }
    ctx.scope.declared.set(resource.name, "param");
  },
};

function readParamType(
  raw: unknown,
  label: string | undefined,
): ParamResource["type"] {
  if (typeof raw !== "string") {
    throw new Error(
      `param "${label}".type must be a string (one of: text, paragraph, number, integer, boolean, date, single, multi)`,
    );
  }
  if (raw === "single" || raw === "multi") return raw;
  const scalar = ScalarKindSchema.safeParse(raw);
  if (!scalar.success) {
    throw new Error(`param "${label}".type: unknown type "${raw}"`);
  }
  return scalar.data;
}

function readParamChoices(
  body: Record<string, unknown>,
  ctx: HclMapContext,
  label: string | undefined,
  kind: "single" | "multi",
): ChoiceSource {
  const choiceBlocks = body["choice"];
  if (Array.isArray(choiceBlocks) && choiceBlocks.length > 0) {
    return {
      kind: "static",
      choices: choiceBlocks.map((c) => ctx.mapChoice(c)),
    };
  }
  if (body["choices"] !== undefined) {
    return ctx.mapChoiceSource(body["choices"]);
  }
  throw new Error(
    `param "${label}" with type "${kind}" must declare \`choice {}\` blocks or a \`choices\` source`,
  );
}

/**
 * Internal adapter — synthesizes the verifier-internal `DataType` shape
 * from a choice-backed `ParamResource` so existing data-type checks
 * (which expect the union shape) can run unchanged. Not part of the
 * public IR.
 */
export function paramToDataType(
  resource: Extract<ParamResource, { type: "single" | "multi" }>,
): DataType {
  if (resource.type === "single") {
    return { kind: "radio", choices: resource.choices };
  }
  return { kind: "checkbox", choices: resource.choices };
}
