/**
 * How a host ends a respondent: the outcome an exit names, its disposition
 * and the closing message the respondent reads.
 *
 * An exit is a `terminate`, the inline `terminate` of a choice or a pick-grid
 * column (`{ outcome, message }`, both optional), or a `quota` whose cell is
 * full. The closing message is, in order:
 *
 *   1. the exit's own `message`;
 *   2. the `message` of the outcome it ends with, when that outcome is
 *      declared;
 *   3. the `message` that `metadata.defaultOutcomes` gives the outcome's
 *      disposition;
 *   4. none, and the host uses its own wording.
 *
 * An exit that names no outcome ends with the built-in `screenOut`. A
 * respondent who finishes the survey without an exit ends with `complete`:
 * `resolveEnding(program, { outcome: "complete" })`. A quota with no
 * `outcome` never ends anyone, so it has no ending.
 *
 * Pass a localized program (`createTranslationIndex(...).localize(locale)`)
 * to get the message in that locale.
 */
import type { Identifier } from "./shared/identifier.ts";
import {
  BUILT_IN_OUTCOMES,
  DEFAULT_TERMINATE_OUTCOME,
  isBuiltInOutcomeName,
  type OutcomeDisposition,
  type OutcomeResource,
} from "./resources/outcome.ts";
import type { DefaultOutcomes } from "./resources/metadata.ts";
import type { QuotaResource } from "./resources/quota.ts";
import type { TerminateResource } from "./resources/terminate.ts";
import { hasNestedBody } from "./resources/nested-body.ts";
import type { Program, Resource } from "./types.ts";

/** The inline `terminate` of a choice or a pick-grid column. */
export interface InlineExit {
  outcome?: Identifier | string;
  message?: string;
}

/** Something that can end a respondent. */
export type Exit = TerminateResource | QuotaResource | InlineExit;

/** How a respondent ends. */
export interface Ending {
  /** The outcome's name, declared or built in. */
  outcome: string;
  /** How the ending counts. */
  disposition: OutcomeDisposition;
  /**
   * The closing message: the exit's own, else its declared outcome's, else
   * the one `metadata.defaultOutcomes` gives its disposition. Absent when
   * none of them has one, and the host uses its own wording.
   */
  message?: string;
}

/**
 * The ending of `exit` in `program`. A quota with no `outcome` never ends
 * anyone and returns `undefined`. The program is expected to verify: an
 * outcome name that resolves to no declared or built-in outcome throws.
 */
export function resolveEnding(
  program: Program,
  exit: TerminateResource | InlineExit,
): Ending;
export function resolveEnding(
  program: Program,
  exit: QuotaResource,
): Ending | undefined;
export function resolveEnding(program: Program, exit: Exit): Ending | undefined;
export function resolveEnding(
  program: Program,
  exit: Exit,
): Ending | undefined {
  const quota = "kind" in exit && exit.kind === "quota";
  if (quota && exit.outcome === undefined) return undefined;
  const name = exit.outcome ?? DEFAULT_TERMINATE_OUTCOME;
  const outcome = isBuiltInOutcomeName(name)
    ? BUILT_IN_OUTCOMES.get(name)
    : findOutcome(program, name);
  if (outcome === undefined)
    throw new Error(`outcome "${name}" is not declared`);
  const message =
    (!quota ? (exit as InlineExit).message : undefined) ??
    outcome.message ??
    defaultOutcomes(program)?.[outcome.disposition]?.message;
  return {
    outcome: outcome.name,
    disposition: outcome.disposition,
    ...(message !== undefined ? { message } : {}),
  };
}

/** The survey's `metadata.defaultOutcomes`, when it has them. */
function defaultOutcomes(program: Program): DefaultOutcomes | undefined {
  for (const resource of program)
    if (resource.kind === "metadata") return resource.defaultOutcomes;
  return undefined;
}

/** The declared outcome named `name`, wherever it is written. */
function findOutcome(
  resources: ReadonlyArray<Resource>,
  name: string,
): OutcomeResource | undefined {
  for (const resource of resources) {
    if (resource.kind === "outcome" && resource.name === name) return resource;
    if (hasNestedBody(resource)) {
      const nested = findOutcome(resource.body, name);
      if (nested) return nested;
    }
  }
  return undefined;
}
