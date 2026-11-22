/**
 * Cross-resource reachability checks.
 *
 * Purely intrinsic — operates on the IR's own flow order. Flags
 * respondent-facing steps that no respondent path can reach:
 *
 *   - **After an unconditional terminate** — a `terminate` with no `when`
 *     (or a constant-`true` `when`) ends the survey for every respondent,
 *     so any question/screen that follows it in document order is dead
 *     content (the "comes after a `<finish/>`" case).
 *   - **Inside an unconditional skip's skipped span** — a `skip` with no
 *     `when` always jumps to its target, so every step strictly between
 *     the skip and its target is skipped for every respondent.
 *   - **A constant-`false` gate** — a respondent-facing step whose own
 *     `when` is the literal `false` can never display (skipped under all
 *     conditions).
 *
 * Conservative by construction. We only ever reason about the decidable
 * fragment — "no condition" (`when` absent) and literal boolean constants:
 *   - A step that is the target of ANY `skip` is never flagged: a jump can
 *     route a respondent to it even when linear fall-through is dead.
 *   - An unconditional `skip` only starts a dead span when its target sits
 *     later in the SAME sequence (a forward jump we can bound locally).
 *   - A conditional terminate/skip (`when` present and not a literal
 *     constant) never marks anything dead — we do not guess at runtime
 *     predicate truth, so false positives stay off.
 *
 * Flow order is document order. A `page`, `group` or `forEach` is one
 * position in its sequence; its body is a sequence of its own, judged only
 * when the container itself is reachable. A skip to an element nested in a
 * container lands on the container's position.
 */
import { SKIP_TARGET_KINDS } from "../resources/skip-targets.ts";
import { hasNestedBody } from "../resources/nested-body.ts";
import type { Finding, Program, Resource } from "../resources/index.ts";
import { parseExpression } from "../expressions/index.ts";

type DeadReason =
  | { kind: "terminate"; name: string; path: string }
  | { kind: "skip"; name: string; target: string; path: string };

/**
 * Walk the program's flow order and append a `low` finding for every
 * respondent-facing step that no respondent can reach. Visited node paths
 * are added to `visited` so the orchestrator counts them toward triage.
 */
export function checkReachability(
  program: Program,
  findings: Finding[],
  visited: Set<string>,
): void {
  const allSkipTargets = collectSkipTargets(program);
  walkSequence(program, "program", allSkipTargets, findings, visited);
}

/**
 * Every `skip.to` in the program (recursing into nested bodies).
 * Used as the revival set: any named step that some skip can jump to is
 * considered reachable and is never flagged.
 */
function collectSkipTargets(resources: ReadonlyArray<Resource>): Set<string> {
  const targets = new Set<string>();
  const visit = (rs: ReadonlyArray<Resource>): void => {
    for (const r of rs) {
      if (r.kind === "skip") targets.add(r.to);
      if (hasNestedBody(r)) visit(r.body);
    }
  };
  visit(resources);
  return targets;
}

/** Every name declared in `r` or nested anywhere inside it. */
function namesWithin(r: Resource): string[] {
  const own = "name" in r && typeof r.name === "string" ? [r.name] : [];
  return hasNestedBody(r) ? [...own, ...r.body.flatMap(namesWithin)] : own;
}

/**
 * Linear reachability pass over one flow sequence (the top-level program,
 * or a page, group or loop body — each body is entered fresh, so it gets
 * its own walk with `live` reset to true).
 */
function walkSequence(
  resources: ReadonlyArray<Resource>,
  basePath: string,
  allSkipTargets: ReadonlySet<string>,
  findings: Finding[],
  visited: Set<string>,
): void {
  // Each name, own or nested, sits at the position of the step holding it.
  const indexByName = new Map<string, number>();
  resources.forEach((r, i) => {
    for (const name of namesWithin(r)) indexByName.set(name, i);
  });
  // Positions a skip can land on.
  const landings = new Set<number>();
  for (const target of allSkipTargets) {
    const i = indexByName.get(target);
    if (i !== undefined) landings.add(i);
  }

  // Pass 1: liveness at every position, in document order.
  const deadAt: (DeadReason | null)[] = [];
  let live = true;
  let deadReason: DeadReason | null = null;
  resources.forEach((r, i) => {
    const path = `${basePath}[${i}]`;
    const name = "name" in r && typeof r.name === "string" ? r.name : undefined;
    // A jump destination revives linear flow: a skip can route a
    // respondent here even when fall-through is dead.
    if (landings.has(i)) {
      live = true;
      deadReason = null;
    }
    deadAt.push(live ? null : deadReason);
    if (r.kind === "terminate" && isUnconditional(getWhen(r))) {
      live = false;
      deadReason = { kind: "terminate", name: name ?? "terminate", path };
    } else if (r.kind === "skip" && isUnconditional(getWhen(r))) {
      const targetIdx = indexByName.get(r.to);
      // Only a forward jump within this sequence yields a bounded dead
      // span (positions between here and the target's). A backward jump
      // or a jump out of this sequence leaves fall-through semantics
      // unclear — abstain rather than risk a false positive.
      if (targetIdx !== undefined && targetIdx > i) {
        live = false;
        deadReason = {
          kind: "skip",
          name: name ?? "skip",
          target: r.to,
          path,
        };
      }
    }
  });

  // Pass 2: judge every step at its position.
  resources.forEach((r, i) => {
    const path = `${basePath}[${i}]`;
    const name = "name" in r && typeof r.name === "string" ? r.name : undefined;

    // Constant-`false` gate: the step can never display regardless of flow.
    if (
      (isRespondentFacing(r.kind) || r.kind === "page") &&
      isLiteralBool(getWhen(r), false)
    ) {
      const wherePath = `${path}.when`;
      visited.add(wherePath);
      findings.push({
        path: wherePath,
        level: "low",
        reason: `\`${name ?? r.kind}\` can never display — its \`when\` is the constant \`false\`, so it is skipped under all conditions. Remove the step or fix the gate.`,
      });
    }

    // Unreachable via flow: its position is inside a dead region opened by
    // an unconditional terminate or skip, and not revived by a jump target.
    const dead = deadAt[i] ?? null;
    if (dead !== null) {
      if (isRespondentFacing(r.kind) || hasNestedBody(r)) {
        visited.add(path);
        findings.push({
          path,
          level: "low",
          reason: reachReason(name ?? r.kind, dead),
          relatedPaths: [dead.path],
        });
      }
    } else if (hasNestedBody(r)) {
      // The container is reachable — analyze its body as its own sequence.
      walkSequence(r.body, `${path}.body`, allSkipTargets, findings, visited);
    }
  });
}

function reachReason(name: string, dead: DeadReason): string {
  if (dead.kind === "terminate") {
    return `\`${name}\` is unreachable: it appears after the unconditional terminate \`${dead.name}\`, which ends the survey for every respondent. Gate that terminate with a \`when\`, move this step before it, or remove it.`;
  }
  return `\`${name}\` is unreachable: the unconditional skip \`${dead.name}\` always jumps to \`${dead.target}\`, skipping every step in between for all respondents. Add a \`when\` to the skip, re-point it, or move this step out of the skipped range.`;
}

function getWhen(r: Resource): string | undefined {
  return "when" in r && typeof r.when === "string" ? r.when : undefined;
}

function isRespondentFacing(kind: Resource["kind"]): boolean {
  return SKIP_TARGET_KINDS.has(kind);
}

/** A gate is unconditional when it is absent or a literal `true`. */
function isUnconditional(when: string | undefined): boolean {
  return when === undefined || isLiteralBool(when, true);
}

/**
 * True when `when` parses to exactly the boolean literal `want`. Anything
 * else (a real predicate, an unparseable string, a non-boolean literal)
 * returns false — we never infer runtime truth here.
 */
function isLiteralBool(when: string | undefined, want: boolean): boolean {
  if (when === undefined) return false;
  const parsed = parseExpression(when);
  if (!parsed.ok) return false;
  return parsed.node.t === "lit" && parsed.node.v === want;
}
