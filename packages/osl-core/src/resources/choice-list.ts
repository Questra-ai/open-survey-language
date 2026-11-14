import { TRANSLATION_FIELDS } from "../shared/translations.ts";
/**
 * `choiceList` — reusable choice list. Referenced from any `ChoiceSource`
 * of kind `fromList` by `name`. The IR's analogue of Decipher's
 * `<define>` + `<insert>` and ConfirmIt's reusable lists.
 */
import { z } from "zod";
import { ANNOTATION_FIELDS } from "../shared/annotations.ts";
import { checkChoiceGroupLabels } from "../verifier/choice-group-labels.ts";
import {
  arrayType,
  unionType,
  valueTypeOf,
} from "../expressions/value-types.ts";
import { ChoiceSchema } from "../shared/choice.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import type { Choice } from "../shared/choice.ts";
import { defineResource, outputSchema } from "./definition.ts";
import { schemaValueType } from "../shared/schema-value-type.ts";

/** @public */
export const ChoiceListResourceSchema = z
  .object({
    kind: z.literal("choiceList"),
    name: IdentifierSchema,
    choices: z.array(ChoiceSchema),
    ...ANNOTATION_FIELDS,
    ...TRANSLATION_FIELDS,
  })
  .superRefine((resource, ctx) => {
    const seen = new Set<string>();
    resource.choices.forEach((choice, i) => {
      const key = `${typeof choice.value}:${JSON.stringify(choice.value)}`;
      if (seen.has(key))
        ctx.addIssue({
          code: "custom",
          path: ["choices", i, "value"],
          message: "choiceList values must be unique by type and value",
        });
      seen.add(key);
    });
  });
/** @public */
export type ChoiceListResource = z.infer<typeof ChoiceListResourceSchema>;

const members = {
  choices: {
    schema: ChoiceListResourceSchema.shape.choices,
    description:
      "Detached unevaluated choice configuration. No respondent state or template evaluation.",
    example: "dictionary.choices",
    type: (resource: ChoiceListResource) =>
      arrayType(
        resource.choices.length
          ? unionType(...resource.choices.map(valueTypeOf))
          : schemaValueType(ChoiceSchema),
      ),
  },
};

export const choiceListKind = defineResource<ChoiceListResource>({
  kind: "choiceList",
  schema: ChoiceListResourceSchema,
  description:
    'Reusable list of choices. Spliced into any Ask via `ChoiceSource = { kind: "fromList", listName: "<name>" }`.',
  authoring: "named",
  members,
  outputPolicy: "closed",
  fromHcl(label, body, ctx) {
    const choicesRaw = body["choices"];
    if (!Array.isArray(choicesRaw)) {
      throw new Error(
        `choiceList "${label}" must declare a \`choices = [...]\` array`,
      );
    }
    const choices = (choicesRaw as unknown[]).map((c) => {
      if (!ctx.isObject(c))
        throw new Error("choiceList choices must contain only choice objects");
      return ctx.mapChoice(c);
    });
    return {
      kind: "choiceList",
      name: label!,
      choices,
    };
  },
  verify(resource, ctx) {
    checkChoiceGroupLabels(
      resource.choices,
      `${ctx.path}.choices`,
      ctx.findings,
    );
    // Shared schema visitation checks all annotated templates and expressions.
    ctx.scope.declared.set(resource.name, "choiceList");
  },
});

/** Consumer-facing contract projection. No expressions, templates or visibility rules are evaluated. */
/** @public */
export const ChoiceListOutputsSchema = outputSchema(members).strip();
/** @public */
export type ChoiceListOutputs = z.infer<typeof ChoiceListOutputsSchema>;
/** @public */
export function choiceListOutputs(
  resource: ChoiceListResource,
): ChoiceListOutputs {
  const parsed = ChoiceListResourceSchema.parse(resource);
  return structuredClone({ choices: parsed.choices });
}
