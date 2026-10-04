/**
 * `choiceList` — reusable choice list. Referenced from any `ChoiceSource`
 * of kind `fromList` by `name`. The IR's analogue of Decipher's
 * `<define>` + `<insert>` and ConfirmIt's reusable lists.
 */
import { z } from "zod";
import { checkChoiceGroupLabels } from "../verifier/choice-group-labels.ts";
import { ChoiceSchema } from "../shared/choice.ts";
import { DocSpanSchema } from "../shared/doc-span.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import type { Choice } from "../shared/choice.ts";
import type { ResourceKindSpec } from "./registry.ts";

/** @public */
export const ChoiceListResourceSchema = z.object({
  kind: z.literal("choiceList"),
  name: IdentifierSchema,
  choices: z.array(ChoiceSchema),
  source: DocSpanSchema.optional(),
});
/** @public */
export type ChoiceListResource = z.infer<typeof ChoiceListResourceSchema>;

export const choiceListKind: ResourceKindSpec<ChoiceListResource> = {
  kind: "choiceList",
  schema: ChoiceListResourceSchema,
  description:
    'Reusable list of choices. Spliced into any Ask via `ChoiceSource = { kind: "fromList", listName: "<name>" }`.',
  authoring: "named",
  exposes: { presented: false, value: false, answered: false },
  fromHcl(label, body, ctx) {
    const choicesRaw = body["choices"];
    if (!Array.isArray(choicesRaw)) {
      throw new Error(
        `choiceList "${label}" must declare a \`choices = [...]\` array`,
      );
    }
    const choices = (choicesRaw as unknown[])
      .filter(ctx.isObject)
      .map((c) => ctx.mapChoice(c));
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
    // Pure dictionary entry; the pre-scan already populated
    // `scope.choiceLists`. Walk each choice's `showIf` to keep
    // expression scope tight.
    resource.choices.forEach((c, i) => {
      const cp = `${ctx.path}.choices[${i}]`;
      ctx.visit(cp);
      if (c.showIf !== undefined) {
        ctx.checkExpressionScope(c.showIf, `${cp}.showIf`);
      }
    });
    ctx.scope.declared.set(resource.name, "choiceList");
  },
};
