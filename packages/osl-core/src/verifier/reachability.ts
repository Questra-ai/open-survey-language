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
 *   - **Inside an unconditional goto's skipped span** — a `goto` with no
 *     `when` always jumps to its target, so every step strictly between
 *     the goto and its target is skipped for every respondent.
 *   - **A constant-`false` gate** — a respondent-facing step whose own
 *     `when` is the literal `false` can never display (skipped under all
 *     conditions).
 *
 * Conservative by construction. We only ever reason about the decidable
 * fragment — "no condition" (`when` absent) and literal boolean constants:
 *   - A step that is the target of ANY `goto` is never flagged: a jump can
 *     route a respondent to it even when linear fall-through is dead.
 *   - An unconditional `goto` only starts a dead span when its target sits
 *     later in the SAME sequence (a forward jump we can bound locally).
 *   - A conditional terminate/goto (`when` present and not a literal
 *     constant) never marks anything dead — we do not guess at runtime
 *     predicate truth, so false positives stay off.
 */
import { GOTO_TARGET_KINDS } from "../resources/goto-targets.ts";
import type { Finding, Program, Resource } from "../resources/index.ts";
import { parseExpression } from "../expressions/index.ts";

type DeadReason =
  | { kind: "terminate"; name: string; path: string }
  | { kind: "goto"; name: string; target: string; path: string };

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
  const allGotoTargets = collectGotoTargets(program);
  walkSequence(program, "program", allGotoTargets, findings, visited);
}

/**
 * Every `goto.target` in the program (recursing into forEach bodies).
 * Used as the revival set: any named step that some goto can jump to is
 * considered reachable and is never flagged.
 */
function collectGotoTargets(resources: ReadonlyArray<Resource>): Set<string> {
  const targets = new Set<string>();
  const visit = (rs: ReadonlyArray<Resource>): void => {
    for (const r of rs) {
      if (r.kind === "goto") targets.add(r.target);
      if (r.kind === "forEach" || r.kind === "group") visit(r.body);
    }
  };
  visit(resources);
  return targets;
}

/**
 * Linear reachability pass over one flow sequence (the top-level program,
 * or a forEach body — each body is entered fresh, so it gets its own walk
 * with `live` reset to true).
 */
function walkSequence(
  resources: ReadonlyArray<Resource>,
  basePath: string,
  allGotoTargets: ReadonlySet<string>,
  findings: Finding[],
  visited: Set<string>,
): void {
  const indexByName = new Map<string, number>();
  resources.forEach((r, i) => {
    if ("name" in r && typeof r.name === "string") indexByName.set(r.name, i);
  });

  let live = true;
  let deadReason: DeadReason | null = null;

  resources.forEach((r, i) => {
    const path = `${basePath}[${i}]`;
    const name = "name" in r && typeof r.name === "string" ? r.name : undefined;
    const isJumpTarget = name !== undefined && allGotoTargets.has(name);

    // A jump destination revives linear flow: a goto can route a
    // respondent here even when fall-through is dead.
    if (isJumpTarget) {
      live = true;
      deadReason = null;
    }

    // Constant-`false` gate: the step can never display regardless of flow.
    if (isRespondentFacing(r.kind) && isLiteralBool(getWhen(r), false)) {
      const wherePath = `${path}.when`;
      visited.add(wherePath);
      findings.push({
        path: wherePath,
        level: "low",
        reason: `\`${name ?? r.kind}\` can never display — its \`when\` is the constant \`false\`, so it is skipped under all conditions. Remove the step or fix the gate.`,
      });
    }

    // Unreachable via flow: inside a dead region opened by an unconditional
    // terminate or goto, and not revived by a jump target.
    if (!live && !isJumpTarget && deadReason !== null) {
      if (isRespondentFacing(r.kind)) {
        visited.add(path);
        findings.push({
          path,
          level: "low",
          reason: reachReason(name ?? r.kind, deadReason),
          relatedPaths: [deadReason.path],
        });
      } else if (r.kind === "forEach" || r.kind === "group") {
        visited.add(path);
        findings.push({
          path,
          level: "low",
          reason: reachReason(
            name ?? (r.kind === "group" ? "group" : "loop"),
            deadReason,
          ),
          relatedPaths: [deadReason.path],
        });
      }
    } else if (r.kind === "forEach" || r.kind === "group") {
      // The container is reachable — analyze its body as its own sequence.
      walkSequence(r.body, `${path}.body`, allGotoTargets, findings, visited);
    }

    // Update liveness for the steps that follow this one.
    if (r.kind === "terminate" && isUnconditional(getWhen(r))) {
      live = false;
      deadReason = { kind: "terminate", name: name ?? "terminate", path };
    } else if (r.kind === "goto" && isUnconditional(getWhen(r))) {
      const targetIdx = indexByName.get(r.target);
      // Only a forward jump within this sequence yields a bounded dead
      // span (steps between here and the target). A backward jump or a
      // jump out of this sequence leaves fall-through semantics unclear —
      // abstain rather than risk a false positive.
      if (targetIdx !== undefined && targetIdx > i) {
        live = false;
        deadReason = {
          kind: "goto",
          name: name ?? "goto",
          target: r.target,
          path,
        };
      }
    }
  });
}

function reachReason(name: string, dead: DeadReason): string {
  if (dead.kind === "terminate") {
    return `\`${name}\` is unreachable: it appears after the unconditional terminate \`${dead.name}\`, which ends the survey for every respondent. Gate that terminate with a \`when\`, move this step before it, or remove it.`;
  }
  return `\`${name}\` is unreachable: the unconditional goto \`${dead.name}\` always jumps to \`${dead.target}\`, skipping every step in between for all respondents. Add a \`when\` to the goto, re-point it, or move this step out of the skipped range.`;
}

function getWhen(r: Resource): string | undefined {
  return "when" in r && typeof r.when === "string" ? r.when : undefined;
}

function isRespondentFacing(kind: Resource["kind"]): boolean {
  return GOTO_TARGET_KINDS.has(kind);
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
