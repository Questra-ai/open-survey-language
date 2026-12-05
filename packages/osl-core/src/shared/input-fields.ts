/**
 * Shared input-resource mixin — fields common to every "input binding"
 * top-level resource (`radio`, `checkbox`, `rank`, the grids, the typed
 * inputs, `maxdiff`, `conjoint`, `recording`, `textHighlight`).
 *
 * This is the structural counterpart of `ELEMENT_FIELDS` (in
 * `element-fields.ts`). It captures the cross-cutting authoring fields
 * — `prompt`, `instructions`, `validation`, `autoSet`, `default`,
 * `disabled`, `optional` — so the per-kind resource files can take the
 * fields they have from one zod object instead of restating each field.
 */
import { expressionField } from "./expression.ts";
import type { Expression } from "./expression.ts";
import { z } from "zod";
import { AutoSetSchema, type AutoSet } from "./auto-set.ts";
import { ConfirmationSchema, type Confirmation } from "./confirmation.ts";
import { ConstraintSchema, type Constraint } from "./constraint.ts";
import { ContentSchema, type Content } from "./content.ts";
import type { HclMapContext } from "../resources/registry.ts";

/**
 * Zod field set that every input-resource schema spreads. Mirrors the
 * `ELEMENT_FIELDS` pattern.
 */
export const INPUT_FIELDS = {
  prompt: ContentSchema,
  /** Respondent-facing answering guidance — see Content / instructions docs. */
  instructions: ContentSchema.optional(),
  validation: z.array(ConstraintSchema).optional(),
  /** One-time soft prompts checked after limits and `validation` pass. */
  confirmation: z.array(ConfirmationSchema).optional(),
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
   * Force-response control. Inputs are **required by default** (omit the
   * field). Set `optional = true` to let the respondent leave the input
   * blank / skip it — the platform's force-response check is relaxed.
   *
   * This is purely a "may be left blank" flag: it adds no opt-out and no
   * separate recorded value. Hosts map it to their own force-response
   * setting.
   *
   * `optional` is only emitted when `true`; required (the default) is the
   * absence of the field, never `optional = false`.
   */
  optional: z.boolean().optional(),
};

export type InputFields = {
  prompt: Content;
  instructions?: Content;
  validation?: Constraint[];
  confirmation?: Confirmation[];
  autoSet?: AutoSet;
  default?: Expression;
  disabled?: Expression;
  optional?: boolean;
};

/**
 * HCL → IR mapper for the input-resource cross-cutting fields. Each per-
 * kind `fromHcl` calls this so it only has to handle the data-type-
 * specific fields (e.g. `choices`, `rows`/`columns`).
 *
 */
export function readInputFields(
  kind: string,
  name: string,
  body: Record<string, unknown>,
  ctx: HclMapContext,
): InputFields {
  const validation = body["validation"];
  const confirmation = body["confirmation"];
  const instructions = ctx.readContent(body["instructions"]);
  const autoSet = readAutoSet(kind, name, body["autoSet"], ctx);
  const optional = readOptional(kind, name, body["optional"], ctx);

  return {
    prompt: ctx.readContent(body["prompt"]) ?? "",
    ...(typeof instructions === "string" && instructions.length > 0
      ? { instructions }
      : {}),
    ...(validation !== undefined
      ? { validation: readValidation(kind, name, validation, ctx) }
      : {}),
    ...(confirmation !== undefined
      ? { confirmation: readConfirmation(kind, name, confirmation, ctx) }
      : {}),
    ...(autoSet !== undefined ? { autoSet } : {}),
    ...(body.default !== undefined
      ? { default: ctx.requireRuntimeExpression(body.default, "default") }
      : {}),
    ...(body.disabled !== undefined
      ? { disabled: ctx.requireRuntimeExpression(body.disabled, "disabled") }
      : {}),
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

function readConfirmation(
  kind: string,
  name: string,
  raw: unknown,
  ctx: HclMapContext,
): Confirmation[] {
  if (!Array.isArray(raw))
    throw new Error(
      `${kind} "${name}" confirmation must be a list of \`{ when, message }\` rules`,
    );
  return ctx.asConfirmation(raw) ?? [];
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
