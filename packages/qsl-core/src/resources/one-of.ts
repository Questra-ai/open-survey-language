import { choiceSourceType } from "../shared/answer-types.ts";
import { memberType, unionType } from "../expressions/value-types.ts";
/**
 * `oneOf` — single-select input binding. Presents a prompt and lets the
 * respondent pick exactly one choice from a `ChoiceSource`.
 *
 * Authored as `oneOf "<Name>" { prompt = "...", choices = { ... } }`.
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

export const OneOfResourceSchema = z.object({
  kind: z.literal("oneOf"),
  name: IdentifierSchema,
  choices: ChoiceSourceSchema,
  ...INPUT_FIELDS,
  ...RESOURCE_TAG_FIELDS,
});

export type OneOfResource = {
  kind: "oneOf";
  name: Identifier;
  choices: ChoiceSource;
} & InputFields &
  ResourceTags;

export const oneOfKind: ResourceKindSpec<OneOfResource> & {
  inputBinding: true;
} = {
  kind: "oneOf",
  schema: OneOfResourceSchema,
  description:
    "Single-select input. Respondent picks one choice from a ChoiceSource.",
  authoring: "named",
  exposes: { presented: true, value: true, answered: true },
  inputBinding: true,
  outputs: { selected: { array: false } },
  outputType(resource, member, ctx) {
    const item = choiceSourceType(resource.choices, ctx);
    if (member === "value") return unionType(memberType(item, "value"), "null");
    if (member === "selected") return unionType(item, "null");
  },
  fromHcl(label, body, ctx) {
    const name = label!;
    if (body["choices"] === undefined) {
      throw new Error(
        `oneOf "${name}" must declare \`choices\` (e.g. \`choices = [ ... ]\` or \`choices = { kind = "fromSelections", ... }\`)`,
      );
    }
    return {
      kind: "oneOf",
      name,
      ...readInputFields("oneOf", name, body, ctx),
      choices: ctx.mapChoiceSource(body["choices"]),
      ...ctx.readResourceTags(body),
      ...ctx.readContested(body),
    };
  },
  verify(resource, ctx) {
    verifyInputResourceCommon(resource, ctx);
    ctx.visitDataType(
      { kind: "oneOf", choices: resource.choices },
      ctx.path,
      resource.name,
    );
  },
};
