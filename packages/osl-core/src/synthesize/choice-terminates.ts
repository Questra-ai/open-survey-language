import type { Identifier } from "../shared/identifier.ts";
import {
  flattenChoices,
  type Choice,
  type ChoiceValue,
} from "../shared/choice.ts";
import type { CheckboxResource } from "../resources/checkbox.ts";
import type { RadioResource } from "../resources/radio.ts";
import type { TerminateResource } from "../resources/terminate.ts";

type ChoiceInputResource = RadioResource | CheckboxResource;

/**
 * One bucket of choice-level terminates: the choices on a single
 * `radio` / `checkbox` resource that all end the survey with the same outcome.
 */
export interface ChoiceTerminateGroup {
  /** The owning input resource. */
  resource: ChoiceInputResource;
  /** Synthetic terminate resource name (`<resource>_term[_<outcome>]`). */
  syntheticName: Identifier;
  /** The `outcome` element the choices end the survey with. */
  outcome: Identifier;
  /** Choices in this bucket, in document order. */
  choices: Choice[];
}

/**
 * Group choice-level `terminate` settings by outcome. Returns an empty
 * list when the resource has no terminating choices (or its choices come
 * from an expression).
 */
export function groupChoiceTerminates(
  resource: ChoiceInputResource,
): ChoiceTerminateGroup[] {
  if (resource.choices.kind !== "static") return [];

  const buckets = new Map<string, { outcome: Identifier; choices: Choice[] }>();
  for (const choice of flattenChoices<Choice>(resource.choices.choices)) {
    if (!choice.terminate) continue;
    const outcome = choice.terminate.outcome as Identifier;
    const existing = buckets.get(outcome);
    if (!existing) buckets.set(outcome, { outcome, choices: [choice] });
    else existing.choices.push(choice);
  }

  if (buckets.size === 0) return [];

  const out: ChoiceTerminateGroup[] = [];
  const multi = buckets.size > 1;
  for (const bucket of buckets.values()) {
    const syntheticName = (
      multi
        ? `${resource.name}_term_${bucket.outcome}`
        : `${resource.name}_term`
    ) as Identifier;
    out.push({
      resource,
      syntheticName,
      outcome: bucket.outcome,
      choices: bucket.choices,
    });
  }
  return out;
}

/**
 * Return a list of synthetic `terminate` resources lifted from the
 * choice-level `terminate` flags on the input. Returns an empty list
 * when the resource has no flagged choices (or its choices are not
 * `static`).
 *
 * The synthetic `when` is a generic OSL expression — adapters
 * that prefer platform-native row references should consume
 * `groupChoiceTerminates` instead and build the cond directly.
 */
export function synthesizeChoiceTerminates(
  resource: ChoiceInputResource,
): TerminateResource[] {
  return groupChoiceTerminates(resource).map((group): TerminateResource => ({
    kind: "terminate",
    name: group.syntheticName,
    outcome: group.outcome,
    when: buildChoiceTerminateWhen(
      group.resource,
      group.choices.map((c) => c.value),
    ),
  }));
}

function buildChoiceTerminateWhen(
  resource: ChoiceInputResource,
  values: ChoiceValue[],
): string {
  const isMulti = resource.kind === "checkbox";
  const lits = values.map(literalForExpression);
  if (isMulti)
    return lits.length === 1
      ? `contains(${resource.name}.value, ${lits[0]})`
      : `containsAny(${resource.name}.value, [${lits.join(", ")}])`;
  return lits.map((l) => `${resource.name}.value == ${l}`).join(" || ");
}

function literalForExpression(value: ChoiceValue): string {
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return String(value);
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * Return true if `resource` is a kind that may carry choice-level
 * terminate flags (i.e. `radio` or `checkbox`).
 */
export function isChoiceInputResource(resource: {
  kind: string;
}): resource is ChoiceInputResource {
  return resource.kind === "radio" || resource.kind === "checkbox";
}
