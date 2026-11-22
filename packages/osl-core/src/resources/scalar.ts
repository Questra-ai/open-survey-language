import { unanswered } from "../expressions/value-types.ts";
import { scalarType } from "../shared/answer-types.ts";
/**
 * `scalar` — primitive-typed input binding. Presents a prompt and binds
 * the response to a primitive scalar (text / paragraph / number / integer
 * / date).
 *
 * Authored as `scalar "<Name>" { prompt = "...", scalar = "text" }`.
 */
import { z } from "zod";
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

const ScalarKindSchema = z.enum([
  "text",
  "paragraph",
  "number",
  "integer",
  "date",
]);
type ScalarKind = z.infer<typeof ScalarKindSchema>;

/** A single typed value has no choices, rows or columns to order. */
const { input: _input, ...SCALAR_INPUT_FIELDS } = INPUT_FIELDS;

export const ScalarResourceSchema = z.object({
  kind: z.literal("scalar"),
  name: IdentifierSchema,
  scalar: ScalarKindSchema,
  ...SCALAR_INPUT_FIELDS,
  ...RESOURCE_TAG_FIELDS,
});

export type ScalarResource = {
  kind: "scalar";
  name: Identifier;
  scalar: ScalarKind;
} & Omit<InputFields, "input"> &
  ResourceTags;

export const scalarKind: ResourceKindSpec<ScalarResource> & {
  inputBinding: true;
} = {
  kind: "scalar",
  schema: ScalarResourceSchema,
  description:
    "Primitive-typed input. Binds the response to a scalar (text/paragraph/number/integer/date).",
  authoring: "named",
  exposes: { presented: true, value: true, answered: true },
  inputBinding: true,
  outputs: {
    selected: { array: false },
  },
  outputType(resource, member) {
    if (member === "value") return unanswered(scalarType(resource.scalar));
  },
  fromHcl(label, body, ctx) {
    const name = label!;
    const scalar = ctx.stripInterp(body["scalar"]) as ScalarKind | undefined;
    if (!scalar) {
      throw new Error(
        `scalar "${name}" must declare \`scalar = "<text|paragraph|number|integer|date>"\``,
      );
    }
    const { input: _authoredInput, ...fields } = readInputFields(
      "scalar",
      name,
      body,
      ctx,
    );
    return {
      kind: "scalar",
      name,
      ...fields,
      scalar,
      ...ctx.readResourceTags(body),
    };
  },
  verify(resource, ctx) {
    verifyInputResourceCommon(resource, ctx);
  },
};
