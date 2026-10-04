import { choiceOutput } from "../shared/answer-types.ts";
/**
 * `manyOf` — multi-select input binding. Presents a prompt and lets the
 * respondent pick zero-or-more choices from a `ChoiceSource`, optionally
 * bounded by `min` / `max`.
 *
 * Authored as `manyOf "<Name>" { prompt = "...", choices = { ... }, min = 1, max = 3 }`.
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

export const ManyOfResourceSchema = z.object({
  kind: z.literal("manyOf"),
  name: IdentifierSchema,
  choices: ChoiceSourceSchema,
  /** Minimum number of selections. Defaults to 0. */
  min: z.number().int().min(0).optional(),
  /** Maximum number of selections. Defaults to unlimited. */
  max: z.number().int().min(1).optional(),
  ...INPUT_FIELDS,
  ...RESOURCE_TAG_FIELDS,
});

export type ManyOfResource = {
  kind: "manyOf";
  name: Identifier;
  choices: ChoiceSource;
  min?: number;
  max?: number;
} & InputFields &
  ResourceTags;

export const manyOfKind: ResourceKindSpec<ManyOfResource> & {
  inputBinding: true;
} = {
  kind: "manyOf",
  schema: ManyOfResourceSchema,
  description:
    "Multi-select input. Respondent picks zero or more choices from a ChoiceSource (optionally min/max bounded).",
  authoring: "named",
  exposes: { presented: true, value: true, answered: true },
  inputBinding: true,
  outputs: { selected: { array: true } },
  outputType: (resource, member, ctx) =>
    choiceOutput(resource.choices, true, member, ctx),
  fromHcl(label, body, ctx) {
    const name = label!;
    if (body["choices"] === undefined) {
      throw new Error(`manyOf "${name}" must declare \`choices\``);
    }
    const min = ctx.toNumber(body["min"]);
    const max = ctx.toNumber(body["max"]);
    return {
      kind: "manyOf",
      name,
      ...readInputFields("manyOf", name, body, ctx),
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
        kind: "manyOf",
        choices: resource.choices,
        ...(resource.min !== undefined ? { min: resource.min } : {}),
        ...(resource.max !== undefined ? { max: resource.max } : {}),
      },
      ctx.path,
      resource.name,
    );
  },
};
