import type { Identifier } from "../shared/identifier.ts";
import {
  flattenChoices,
  type Choice,
  type ChoiceValue,
} from "../shared/choice.ts";
import type { CheckboxResource } from "../resources/checkbox.ts";
import type { RadioResource } from "../resources/radio.ts";
import type { RadioGridResource } from "../resources/radio-grid.ts";
import type { CheckboxGridResource } from "../resources/checkbox-grid.ts";
import type { TerminateResource } from "../resources/terminate.ts";
import { DEFAULT_TERMINATE_OUTCOME } from "../resources/outcome.ts";

type ChoiceInputResource = RadioResource | CheckboxResource;

/**
 * One bucket of choice-level terminates: the choices on a single
 * `radio` / `checkbox` resource that end the survey the same way, with the
 * same outcome and the same message.
 */
export interface ChoiceTerminateGroup {
  /** The owning input resource. */
  resource: ChoiceInputResource;
  /** Synthetic terminate resource name (`<resource>_term[_<outcome>[_<n>]]`). */
  syntheticName: Identifier;
  /**
   * The outcome the choices end the survey with: the one they name, or the
   * built-in `screenOut` when they name none.
   */
  outcome: Identifier;
  /** The message that replaces the outcome's for this exit, when given. */
  message?: string;
  /** Choices in this bucket, in document order. */
  choices: Choice[];
}

/**
 * Group choice-level `terminate` settings by outcome and message. Returns an
 * empty list when the resource has no terminating choices (or its choices
 * come from an expression).
 */
export function groupChoiceTerminates(
  resource: ChoiceInputResource,
): ChoiceTerminateGroup[] {
  if (resource.choices.kind !== "static") return [];
  return groupTerminatingEntries(
    resource,
    flattenChoices<Choice>(resource.choices.choices),
  );
}

/**
 * Bucket entries that carry a `terminate` by outcome and message, naming each
 * bucket's synthetic terminate after the owning resource.
 */
export function groupTerminatingEntries<
  R extends { name: string },
  E extends Choice,
>(
  resource: R,
  entries: readonly E[],
): Array<{
  resource: R;
  syntheticName: Identifier;
  outcome: Identifier;
  message?: string;
  choices: E[];
}> {
  const buckets = new Map<
    string,
    { outcome: Identifier; message?: string; choices: E[] }
  >();
  for (const entry of entries) {
    if (!entry.terminate) continue;
    const outcome = (entry.terminate.outcome ??
      DEFAULT_TERMINATE_OUTCOME) as Identifier;
    const message = entry.terminate.message;
    const key = JSON.stringify([outcome, message ?? null]);
    const existing = buckets.get(key);
    if (existing) existing.choices.push(entry);
    else
      buckets.set(key, {
        outcome,
        ...(message !== undefined ? { message } : {}),
        choices: [entry],
      });
  }
  const all = [...buckets.values()];
  const perOutcome = (outcome: string) =>
    all.filter((bucket) => bucket.outcome === outcome).length;
  const seen = new Map<string, number>();
  return all.map((bucket) => {
    const n = (seen.get(bucket.outcome) ?? 0) + 1;
    seen.set(bucket.outcome, n);
    const base =
      all.length > 1
        ? `${resource.name}_term_${bucket.outcome}`
        : `${resource.name}_term`;
    const syntheticName = (
      perOutcome(bucket.outcome) > 1 ? `${base}_${n}` : base
    ) as Identifier;
    return { resource, syntheticName, ...bucket };
  });
}

/**
 * Return a list of synthetic `terminate` resources lifted from the
 * choice-level `terminate` settings on the input. Each carries the outcome
 * (the built-in `screenOut` when the choices name none) and the message, when
 * given. Returns an empty list when the resource has no terminating choices
 * (or its choices are not `static`).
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
    ...(group.message !== undefined ? { message: group.message } : {}),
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

/** A grid whose columns may carry `terminate`. */
type PickGridResource = RadioGridResource | CheckboxGridResource;

/**
 * One bucket of column-level terminates on a `radioGrid` or `checkboxGrid`:
 * the columns that end the survey the same way. A respondent who picks any
 * of them in any row exits.
 */
export interface GridColumnTerminateGroup {
  resource: PickGridResource;
  /** Synthetic terminate resource name (`<grid>_term[_<outcome>[_<n>]]`). */
  syntheticName: Identifier;
  /** The outcome named, or the built-in `screenOut`. */
  outcome: Identifier;
  message?: string;
  /** Columns in this bucket, in document order. */
  columns: Choice[];
}

/**
 * Group column-level `terminate` settings by outcome and message. Returns an
 * empty list when no column carries one (or the columns come from an
 * expression).
 */
export function groupGridColumnTerminates(
  resource: PickGridResource,
): GridColumnTerminateGroup[] {
  if (resource.columns.kind !== "static") return [];
  return groupTerminatingEntries(
    resource,
    flattenChoices<Choice>(resource.columns.choices),
  ).map(({ choices, ...group }) => ({ ...group, columns: choices }));
}

/**
 * Synthetic `terminate` resources for the terminating columns of a pick grid:
 * each ends a respondent who picks one of its columns in any row, read
 * through `.value`.
 */
export function synthesizeGridColumnTerminates(
  resource: PickGridResource,
): TerminateResource[] {
  return groupGridColumnTerminates(resource).map((group) => ({
    kind: "terminate",
    name: group.syntheticName,
    outcome: group.outcome,
    ...(group.message !== undefined ? { message: group.message } : {}),
    when: buildGridColumnTerminateWhen(
      resource,
      group.columns.map((c) => c.value),
    ),
  }));
}

function buildGridColumnTerminateWhen(
  resource: PickGridResource,
  values: ChoiceValue[],
): string {
  const lits = values.map(literalForExpression);
  const listed = lits.length === 1 ? undefined : `[${lits.join(", ")}]`;
  if (resource.kind === "radioGrid") {
    const picks = `[for row, pick in ${resource.name}.value : pick]`;
    return listed
      ? `containsAny(${picks}, ${listed})`
      : `contains(${picks}, ${lits[0]})`;
  }
  const test = listed
    ? `containsAny(picks, ${listed})`
    : `contains(picks, ${lits[0]})`;
  return `length([for row, picks in ${resource.name}.value : row if ${test}]) > 0`;
}

/** Whether `resource` is a grid whose columns may carry `terminate`. */
export function isPickGridResource(resource: {
  kind: string;
}): resource is PickGridResource {
  return resource.kind === "radioGrid" || resource.kind === "checkboxGrid";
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
