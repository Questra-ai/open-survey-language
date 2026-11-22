/**
 * Shared input-resource mixin — fields common to every "input binding"
 * top-level resource (`radio`, `checkbox`, `rank`, `matrix`, the typed inputs,
 * `experiment`).
 *
 * This is the structural counterpart of `RESOURCE_TAG_FIELDS` (in
 * `resource-tags.ts`). It captures the cross-cutting authoring fields
 * — `prompt`, `instructions`, `input`,
 * `validation`, `autoSet`, `noAnswer` — so the per-kind
 * resource files can spread one zod object instead of restating each
 * field.
 *
 * The implicit-parameter set used by `ChoiceSource.filter` /
 * `InputSpec.orderFrom` predicates also lives here, centralized so verifier / data-type checks
 * don't reach into a kind file.
 */
import { expressionField } from "./expression.ts";
import type { Expression } from "./expression.ts";
import { z } from "zod";
import { AutoSetSchema, type AutoSet } from "./auto-set.ts";
import { ConstraintSchema, type Constraint } from "./constraint.ts";
import { ContentSchema, type Content } from "./content.ts";
import { InputSpecSchema, type InputSpec } from "./input-spec.ts";
import { NoAnswerSchema, type NoAnswer } from "./no-answer.ts";
import type { HclMapContext } from "../resources/registry.ts";

/**
 * Implicit single-arg param names accepted in any predicate-shaped
 * expression: `ChoiceSource.filter`, `InputSpec.orderFrom`, and the
 * `filter(arr, "<predicate>")` standard function. All three names are
 * interchangeable in source — the verifier treats every entry here as
 * "in scope" inside a predicate body so the bare-body form parses
 * cleanly regardless of which alias the author picked.
 *
 * Authoring guidance:
 *   - `choice` — canonical name for `ChoiceSource.filter` predicates.
 *   - `c`      — short alias; accepted everywhere.
 *   - `item`   — also accepted.
 *
 * Diff normalization: when the predicate is an arrow expression, the
 * normalizer in `../expressions/normalize.ts` renames the arrow's
 * single param to `choice` so diff comparisons across alias choices
 * collapse cleanly.
 */
export { FILTER_IMPLICIT_PARAMS } from "./choice-bindings.ts";

/**
 * Zod field set that every input-resource schema spreads. Mirrors the
 * `RESOURCE_TAG_FIELDS` pattern.
 */
export const INPUT_FIELDS = {
  prompt: ContentSchema,
  /** Respondent-facing answering guidance — see Content / instructions docs. */
  instructions: ContentSchema.optional(),
  input: InputSpecSchema.optional(),
  validation: z.array(ConstraintSchema).optional(),
  /**
   * Conditional skip-and-bind. When `autoSet.when` evaluates true at
   * runtime, the resource is NOT presented; the bound value is
   * `autoSet.value` evaluated in the same scope. When false, the
   * resource is presented normally. See `AutoSetSchema` for rationale.
   */
  autoSet: AutoSetSchema.optional(),
  /** Initialize once while unanswered; never overwrite respondent edits. */
  default: expressionField("resourceValue").optional(),
  /** Server-authoritative editability; does not hide or clear this input. */
  disabled: expressionField("boolean").optional(),
  /**
   * "Don't know" / "Refuse" / "NA" sentinel kept distinct from the answer
   * space. See `NoAnswerSchema` for the field-by-field semantics.
   */
  noAnswer: NoAnswerSchema.optional(),
  /**
   * Force-response control. Inputs are **required by default** (omit the
   * field). Set `optional = true` to let the respondent leave the input
   * blank / skip it — the platform's force-response check is relaxed.
   *
   * This is purely a "may be left blank" flag: unlike `noAnswer`, it adds
   * **no** opt-out widget ("Prefer not to answer") and **no** separate
   * recorded data column. Hosts map it to their own
   * force-response setting.
   *
   * `optional` is only emitted when `true`; required (the default) is the
   * absence of the field, never `optional = false`.
   */
  optional: z.boolean().optional(),
};

export type InputFields = {
  prompt: Content;
  instructions?: Content;
  input?: InputSpec;
  validation?: Constraint[];
  autoSet?: AutoSet;
  default?: Expression;
  disabled?: Expression;
  noAnswer?: NoAnswer;
  optional?: boolean;
};

/**
 * HCL → IR mapper for the input-resource cross-cutting fields. Each per-
 * kind `fromHcl` calls this so it only has to handle the data-type-
 * specific fields (e.g. `choices`, `rows`/`cols`, `experiment`).
 *
 */
export function readInputFields(
  kind: string,
  name: string,
  body: Record<string, unknown>,
  ctx: HclMapContext,
): InputFields {
  const inputRaw = body["input"];
  const validation = body["validation"];
  const instructions = ctx.readContent(body["instructions"]);
  const autoSet = readAutoSet(kind, name, body["autoSet"], ctx);
  const noAnswer = readNoAnswer(kind, name, body["noAnswer"], ctx);
  const optional = readOptional(kind, name, body["optional"], ctx);

  return {
    prompt: ctx.readContent(body["prompt"]) ?? "",
    ...(typeof instructions === "string" && instructions.length > 0
      ? { instructions }
      : {}),
    ...(inputRaw !== undefined ? { input: ctx.asInputSpec(inputRaw) } : {}),
    ...(validation !== undefined
      ? { validation: readValidation(kind, name, validation, ctx) }
      : {}),
    ...(autoSet !== undefined ? { autoSet } : {}),
    ...(body.default !== undefined
      ? { default: ctx.requireRuntimeExpression(body.default, "default") }
      : {}),
    ...(body.disabled !== undefined
      ? { disabled: ctx.requireRuntimeExpression(body.disabled, "disabled") }
      : {}),
    ...(noAnswer !== undefined ? { noAnswer } : {}),
    // Required is the default — only carry the flag when explicitly optional.
    ...(optional ? { optional: true } : {}),
  };
}

function readValidation(
  kind: string,
  name: string,
  raw: unknown,
  ctx: HclMapContext,
): Constraint[] {
  if (!Array.isArray(raw))
    throw new Error(
      `${kind} "${name}" validation must be a list of \`{ expression, message }\` rules`,
    );
  return ctx.asValidation(raw) ?? [];
}

/**
 * Parse the `optional` force-response flag. Accepts a literal `true` /
 * `false` (or omission); anything else is an authoring error. Returns the
 * boolean so the caller only stores it when `true`.
 */
function readOptional(
  kind: string,
  name: string,
  raw: unknown,
  ctx: HclMapContext,
): boolean {
  if (raw === undefined) return false;
  const v = ctx.stripInterp(raw);
  if (v === true) return true;
  if (v === false) return false;
  throw new Error(
    `${kind} "${name}" optional must be \`true\` or \`false\` (or omitted). Got: ${JSON.stringify(raw)}`,
  );
}

function readAutoSet(
  kind: string,
  name: string,
  raw: unknown,
  ctx: HclMapContext,
): AutoSet | undefined {
  if (raw === undefined) return undefined;
  if (!ctx.isObject(raw)) {
    throw new Error(
      `${kind} "${name}" autoSet must be an object \`{ when = "...", value = "..." }\``,
    );
  }
  return {
    when: ctx.requireRuntimeExpression(raw["when"], "autoSet.when"),
    value: ctx.requireRuntimeExpression(raw["value"], "autoSet.value"),
  };
}

function readNoAnswer(
  kind: string,
  name: string,
  raw: unknown,
  ctx: HclMapContext,
): NoAnswer | undefined {
  if (raw === undefined) return undefined;
  if (!ctx.isObject(raw)) {
    throw new Error(
      `${kind} "${name}" noAnswer must be an object \`{ code = "...", label = "..." }\``,
    );
  }
  const code = ctx.stripInterp(raw["code"]) as string | undefined;
  if (!code) {
    throw new Error(`${kind} "${name}" noAnswer.code is required`);
  }
  const lbl = ctx.readContent(raw["label"]);
  if (!lbl) {
    throw new Error(`${kind} "${name}" noAnswer.label is required`);
  }
  const out: NoAnswer = { code, label: lbl };
  if (typeof raw["optional"] === "boolean") {
    out.optional = raw["optional"];
  }
  return out;
}
