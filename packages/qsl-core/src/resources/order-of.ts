import { choiceOutput } from "../shared/answer-types.ts";
/**
 * `orderOf` — ranked input binding. Presents a prompt and lets the
 * respondent rank choices from a `ChoiceSource`, optionally bounded by
 * `min` / `max` rank slots.
 *
 * Authored as `orderOf "<Name>" { prompt = "...", choices = { ... }, min = 1, max = 5 }`.
 */
import { z } from "zod";
import {
  ChoiceSourceSchema,
  type ChoiceSource,
} from "../shared/choice-source.ts";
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
import type { ResourceKindSpec } from "./registry.ts";

export const OrderOfResourceSchema = z.object({
  kind: z.literal("orderOf"),
  name: IdentifierSchema,
  choices: ChoiceSourceSchema,
  min: z.number().int().min(0).optional(),
  max: z.number().int().min(1).optional(),
  ...INPUT_FIELDS,
  ...RESOURCE_TAG_FIELDS,
});

export type OrderOfResource = {
  kind: "orderOf";
  name: Identifier;
  choices: ChoiceSource;
  min?: number;
  max?: number;
} & InputFields &
  ResourceTags;

export const orderOfKind: ResourceKindSpec<OrderOfResource> & {
  inputBinding: true;
} = {
  kind: "orderOf",
  schema: OrderOfResourceSchema,
  description:
    "Ranked input. Respondent ranks choices from a ChoiceSource (optionally min/max bounded).",
  authoring: "named",
  exposes: { presented: true, value: true, answered: true },
  inputBinding: true,
  outputs: { selected: { array: true } },
  outputType: (resource, member, ctx) =>
    choiceOutput(resource.choices, true, member, ctx),
  fromHcl(label, body, ctx) {
    const name = label!;
    if (body["choices"] === undefined) {
      throw new Error(`orderOf "${name}" must declare \`choices\``);
    }
    const min = ctx.toNumber(body["min"]);
    const max = ctx.toNumber(body["max"]);
    return {
      kind: "orderOf",
      name,
      ...readInputFields("orderOf", name, body, ctx),
      choices: ctx.mapChoiceSource(body["choices"]),
      ...(min !== undefined ? { min } : {}),
      ...(max !== undefined ? { max } : {}),
      ...ctx.readResourceTags(body),
      ...ctx.readContested(body),
    };
  },
  verify(resource, ctx) {
    verifyInputResourceCommon(resource, ctx);
    ctx.visitDataType(
      {
        kind: "orderOf",
        choices: resource.choices,
        ...(resource.min !== undefined ? { min: resource.min } : {}),
        ...(resource.max !== undefined ? { max: resource.max } : {}),
      },
      ctx.path,
      resource.name,
    );
  },
};
