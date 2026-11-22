/**
 * `choiceList` — reusable choice list: define a list once and use it wherever
 * it is needed, read as `<name>.choices` (`choices = brands.choices`).
 */
import { z } from "zod";
import { ANNOTATION_FIELDS } from "../shared/annotations.ts";
import { checkChoiceGroups } from "../verifier/choice-group-labels.ts";
import { arrayType, unionType } from "../expressions/value-types.ts";
import {
  ChoiceSchema,
  choiceEntriesSchema,
  isChoiceGroup,
  type Choice,
  type ChoiceGroup,
} from "../shared/choice.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import { defineResource, outputSchema } from "./definition.ts";
import { checkOutcomeReference } from "./outcome.ts";
import { schemaValueType } from "../shared/schema-value-type.ts";
import { writtenEntryType } from "../shared/answer-types.ts";

/** @public */
export const ChoiceListResourceSchema = z.object({
  kind: z.literal("choiceList"),
  name: IdentifierSchema,
  choices: choiceEntriesSchema(ChoiceSchema, "choiceList"),
  ...ANNOTATION_FIELDS,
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
          ? unionType(...resource.choices.map(writtenEntryType))
          : schemaValueType(ChoiceSchema),
      ),
  },
};

export const choiceListKind = defineResource<ChoiceListResource>({
  kind: "choiceList",
  schema: ChoiceListResourceSchema,
  description:
    "Reusable list of choices and groups. A question uses it as `choices = <name>.choices`.",
  authoring: "named",
  members,
  fromHcl(label, body, ctx) {
    const choicesRaw = body["choices"];
    if (!Array.isArray(choicesRaw)) {
      throw new Error(
        `choiceList "${label}" must declare a \`choices = [...]\` array`,
      );
    }
    const source = ctx.mapChoiceEntries(choicesRaw, {
      owner: `choiceList "${label}"`,
    });
    return {
      kind: "choiceList",
      name: label!,
      choices: source.kind === "static" ? source.choices : [],
    };
  },
  verify(resource, ctx) {
    checkChoiceGroups(resource.choices, `${ctx.path}.choices`, ctx.findings);
    resource.choices.forEach((entry, i) => {
      const at = `${ctx.path}.choices[${i}]`;
      const choices: Array<[Choice, string]> = isChoiceGroup<
        Choice,
        ChoiceGroup
      >(entry)
        ? entry.choices.map((choice, j) => [choice, `${at}.choices[${j}]`])
        : [[entry, at]];
      for (const [choice, path] of choices)
        if (choice.terminate?.outcome !== undefined)
          checkOutcomeReference(
            choice.terminate.outcome,
            `${path}.terminate.outcome`,
            ctx.scope,
            ctx.emit,
            { owner: "a choice's `terminate.outcome`" },
          );
    });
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
