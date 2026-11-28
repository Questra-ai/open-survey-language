import { z } from "zod";
import {
  ChoiceValueSchema,
  flattenChoices,
  type ChoiceValue,
} from "../shared/choice.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import { parseExpression, type Node } from "../expressions/parse.ts";
import type { PickResource } from "./pick.ts";
import type { HclMapContext, VerifyContext } from "./registry.ts";

const TargetSchema = z.strictObject({
  name: IdentifierSchema,
  values: z.array(ChoiceValueSchema).min(1),
  n: z.number().int().positive(),
});

export const PickTargetsSchema = z
  .array(TargetSchema)
  .min(1)
  .superRefine((targets, ctx) => {
    const names = new Set<string>();
    for (const [i, target] of targets.entries()) {
      if (names.has(target.name))
        ctx.addIssue({
          code: "custom",
          path: [i, "name"],
          message: `Duplicate pick target "${target.name}"`,
        });
      names.add(target.name);
      const values = new Set<ChoiceValue>();
      for (const [j, value] of target.values.entries()) {
        if (values.has(value))
          ctx.addIssue({
            code: "custom",
            path: [i, "values", j],
            message: `Repeated value ${JSON.stringify(value)} in target "${target.name}"`,
          });
        values.add(value);
      }
    }
  });

export function readPickTargets(
  raw: unknown,
  ctx: HclMapContext,
): PickResource["targets"] {
  if (raw === undefined) return undefined;
  if (!ctx.isObject(raw))
    throw new Error('A pick target needs a name: target "group" { ... }');
  return Object.keys(raw)
    .sort()
    .flatMap((name) => {
      const blocks = raw[name];
      if (!Array.isArray(blocks))
        throw new Error(`Expected a named target block for "${name}"`);
      return blocks.map((block) => {
        if (!ctx.isObject(block))
          throw new Error(`Expected a target block for "${name}"`);
        if ("name" in block)
          throw new Error("The target name belongs in its block label");
        const values = Array.isArray(block.values)
          ? block.values.map((v) => ctx.readPlainText(v, "values"))
          : block.values;
        // Structural validation also checks normalized programs supplied as JSON.
        return { ...block, name, values, n: block.n } as z.infer<
          typeof TargetSchema
        >;
      });
    });
}

/** Only reject coverage errors when the complete candidate domain is known. */
function candidateKeys(
  source: Node,
  ctx: VerifyContext,
): ChoiceValue[] | undefined {
  if (source.t === "arr") {
    const keys: ChoiceValue[] = [];
    for (const item of source.items) {
      const key =
        item.t === "obj"
          ? item.entries.find(([field]) => field === "value")?.[1]
          : item;
      if (key?.t !== "lit" || key.v === null) return undefined;
      keys.push(key.v);
    }
    return keys;
  }
  if (source.t !== "member" || source.computed || source.obj.t !== "ident")
    return undefined;
  const resources = ctx.scope.resourceScopes?.resources;
  const owner = resources?.get(source.obj.name);
  if (source.prop === "versions" && owner?.kind === "table" && owner.rows) {
    return [
      ...new Set(
        owner.rows
          .map((row) => row.version)
          .filter((v): v is ChoiceValue => v != null),
      ),
    ];
  }
  if (source.prop === "choices" && owner?.kind === "choiceList")
    return flattenChoices(owner.choices).map((choice) => choice.value);
  if (
    (source.prop === "selected" || source.prop === "choices") &&
    owner?.kind === "checkbox"
  ) {
    if (owner.choices.kind === "static")
      return flattenChoices(owner.choices.choices).map(
        (choice) => choice.value,
      );
    const ref = parseExpression(owner.choices.expression);
    if (
      ref.ok &&
      ref.node.t === "member" &&
      ref.node.prop === "choices" &&
      ref.node.obj.t === "ident"
    ) {
      const list = resources?.get(ref.node.obj.name);
      if (list?.kind === "choiceList")
        return flattenChoices(list.choices).map((choice) => choice.value);
    }
  }
  return undefined;
}

export function verifyTargetDomain(
  pick: PickResource,
  ctx: VerifyContext,
): void {
  const parsed = parseExpression(pick.from);
  if (!parsed.ok || !pick.targets) return;
  const keys = candidateKeys(parsed.node, ctx);
  if (!keys) return;
  const domain = new Set(keys);
  const covered = new Set<ChoiceValue>();
  for (const [i, target] of pick.targets.entries()) {
    for (const key of target.values) {
      covered.add(key);
      if (!domain.has(key))
        ctx.emit({
          path: `${ctx.path}.targets[${i}].values`,
          level: "low",
          reason: `Target "${target.name}" includes ${JSON.stringify(key)}, outside the pick's candidate domain`,
        });
    }
  }
  for (const key of domain)
    if (!covered.has(key))
      ctx.emit({
        path: `${ctx.path}.from`,
        level: "low",
        reason: `No target covers candidate ${JSON.stringify(key)}`,
      });
}
