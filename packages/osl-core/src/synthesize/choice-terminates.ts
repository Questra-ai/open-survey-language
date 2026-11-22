import type { Identifier } from "../shared/identifier.ts";
import type { Choice, ChoiceValue } from "../shared/choice.ts";
import type { Content } from "../shared/content.ts";
import type { CheckboxResource } from "../resources/checkbox.ts";
import type { RadioResource } from "../resources/radio.ts";
import type { TerminateResource } from "../resources/terminate.ts";

type ChoiceInputResource = RadioResource | CheckboxResource;

/**
 * One bucket of choice-level terminates: the choices on a single
 * `radio` / `checkbox` resource that all terminate with the same code.
 */
export interface ChoiceTerminateGroup {
  /** The owning input resource. */
  resource: ChoiceInputResource;
  /** Synthetic terminate resource name (`<resource>_term[_<code>]`). */
  syntheticName: Identifier;
  /** Terminate reason code (defaults to `screenOut`). */
  code: Identifier;
  /** First non-empty respondent message in the bucket, if any. */
  message: Content | undefined;
  /** Choices in this bucket, in document order. */
  choices: Choice[];
}

/**
 * Group choice-level `terminate` flags by termination code. Returns
 * an empty list when the resource has no flagged choices (or its
 * choices are not `static`).
 */
export function groupChoiceTerminates(
  resource: ChoiceInputResource,
): ChoiceTerminateGroup[] {
  if (resource.choices.kind !== "static") return [];

  const buckets = new Map<
    string,
    { code: Identifier; message: Content | undefined; choices: Choice[] }
  >();
  for (const choice of resource.choices.choices) {
    if (!choice.terminate) continue;
    const code = (choice.terminate.code ?? "screenOut") as Identifier;
    const existing = buckets.get(code);
    if (!existing) {
      buckets.set(code, {
        code,
        message: choice.terminate.message,
        choices: [choice],
      });
    } else {
      if (
        existing.message === undefined &&
        choice.terminate.message !== undefined
      ) {
        existing.message = choice.terminate.message;
      }
      existing.choices.push(choice);
    }
  }

  if (buckets.size === 0) return [];

  const out: ChoiceTerminateGroup[] = [];
  const multi = buckets.size > 1;
  for (const bucket of buckets.values()) {
    const syntheticName = (
      multi ? `${resource.name}_term_${bucket.code}` : `${resource.name}_term`
    ) as Identifier;
    out.push({
      resource,
      syntheticName,
      code: bucket.code,
      message: bucket.message,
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
  return groupChoiceTerminates(resource).map((group) => {
    const synthetic: TerminateResource = {
      kind: "terminate",
      name: group.syntheticName,
      outcome: group.code,
      when: buildChoiceTerminateWhen(
        group.resource,
        group.choices.map((c) => c.value),
      ),
    };
    if (group.message !== undefined) synthetic.message = group.message;
    return synthetic;
  });
}

function buildChoiceTerminateWhen(
  resource: ChoiceInputResource,
  values: ChoiceValue[],
): string {
  const isMulti = resource.kind === "checkbox";
  const lits = values.map(literalForExpression);
  if (isMulti) {
    return lits.map((l) => `contains(${resource.name}, ${l})`).join(" || ");
  }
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
