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
  kind: z.literal("receive"),
  name: IdentifierSchema,
  from: ExternalSourceSchema,
  default: expressionField("resourceValue").optional(),
  ...RESOURCE_TAG_FIELDS,
};

const PrimitiveReceiveSchema = z.object({
  ...RECEIVE_COMMON_FIELDS,
  type: ScalarKindSchema,
});

const SingleReceiveSchema = z.object({
  ...RECEIVE_COMMON_FIELDS,
  type: z.literal("single"),
  choices: ChoiceSourceSchema,
});

const MultiReceiveSchema = z.object({
  ...RECEIVE_COMMON_FIELDS,
  type: z.literal("multi"),
  choices: ChoiceSourceSchema,
});

export const ReceiveResourceSchema = z.discriminatedUnion("type", [
  PrimitiveReceiveSchema,
  SingleReceiveSchema,
  MultiReceiveSchema,
]);

type ReceiveCommon = {
  kind: "receive";
  name: Identifier;
  from: ExternalSource;
  default?: Expression;
} & ResourceTags;

export type ReceiveResource =
  | (ReceiveCommon & { type: ScalarKind })
  | (ReceiveCommon & { type: "single"; choices: ChoiceSource })
  | (ReceiveCommon & { type: "multi"; choices: ChoiceSource });

export const receiveKind: ResourceKindSpec<ReceiveResource> = {
  kind: "receive",
  schema: ReceiveResourceSchema as unknown as z.ZodType<ReceiveResource>,
  description:
    "External binding. Pulls a value from a URL param, sample-source field, or constant. Decipher export: extraVariables / samplesource var — see core/docs/platform-decipher.md.",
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
    const type = readReceiveType(body["type"], label);

    const common: ReceiveCommon = {
      kind: "receive",
      name: label!,
      from: ctx.mapExternalSource(body["from"]),
      ...(dflt !== undefined ? { default: dflt } : {}),
      ...ctx.readResourceTags(body),
    };

    if (type === "single" || type === "multi") {
      const choices = readReceiveChoices(body, ctx, label, type);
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
      ctx.visitDataType(receiveToDataType(resource), `${ctx.path}.type`);
    }
    ctx.scope.declared.set(resource.name, "receive");
  },
};

function readReceiveType(
  raw: unknown,
  label: string | undefined,
): ReceiveResource["type"] {
  if (typeof raw !== "string") {
    throw new Error(
      `receive "${label}".type must be a string (one of: text, paragraph, number, integer, boolean, date, single, multi)`,
    );
  }
  if (raw === "single" || raw === "multi") return raw;
  const scalar = ScalarKindSchema.safeParse(raw);
  if (!scalar.success) {
    throw new Error(`receive "${label}".type: unknown type "${raw}"`);
  }
  return scalar.data;
}

function readReceiveChoices(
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
    `receive "${label}" with type "${kind}" must declare \`choice {}\` blocks or a \`choices\` source`,
  );
}

/**
 * Internal adapter — synthesizes the verifier-internal `DataType` shape
 * from a choice-backed `ReceiveResource` so existing data-type checks
 * (which expect the union shape) can run unchanged. Not part of the
 * public IR.
 */
export function receiveToDataType(
  resource: Extract<ReceiveResource, { type: "single" | "multi" }>,
): DataType {
  if (resource.type === "single") {
    return { kind: "oneOf", choices: resource.choices };
  }
  return { kind: "manyOf", choices: resource.choices };
}
