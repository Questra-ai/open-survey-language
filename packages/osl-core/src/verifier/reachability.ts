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
 *
 * Flow order is the document's order of positions. At the top level a
 * presented element (a question, `present`, `group` or `forEach`) that names
 * a declared page sits at that page's position, where its `page` block is,
 * not where the element is written; it is judged there, and a `goto` to it
 * lands there. Everything else sits where it is written. Pages are declared
 * only at the top level, so inside a body document order is the only order.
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
  const declared = new Map<string, number>();
  program.forEach((r, i) => {
    if (r.kind === "page" && !declared.has(r.name)) declared.set(r.name, i);
  });
  walkSequence(program, "program", allGotoTargets, findings, visited, (r) => {
    const page = isPresented(r.kind) ? pageName(r) : undefined;
    const at = page === undefined ? undefined : declared.get(page);
    return at === undefined ? undefined : { page: page!, at };
  });
}

/** Where a top-level element sits when it is on a declared page. */
type PagePosition = { page: string; at: number };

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
 * or a forEach/group body — each body is entered fresh, so it gets its own
 * walk with `live` reset to true). `onPage` places a top-level element on
 * its declared page's position; bodies have no page positions.
 */
function walkSequence(
  resources: ReadonlyArray<Resource>,
  basePath: string,
  allGotoTargets: ReadonlySet<string>,
  findings: Finding[],
  visited: Set<string>,
  onPage: (r: Resource) => PagePosition | undefined = () => undefined,
): void {
  const indexByName = new Map<string, number>();
  resources.forEach((r, i) => {
    if ("name" in r && typeof r.name === "string") indexByName.set(r.name, i);
  });
  const placed = resources.map((r) => onPage(r));
  const position = (i: number): number => placed[i]?.at ?? i;
  // Positions a goto can land on: the target itself, or the declared page
  // it sits on.
  const landings = new Set<number>();
  for (const target of allGotoTargets) {
    const i = indexByName.get(target);
    if (i !== undefined) landings.add(position(i));
  }

  // Pass 1: liveness at every position, in document order.
  const deadAt: (DeadReason | null)[] = [];
  let live = true;
  let deadReason: DeadReason | null = null;
  resources.forEach((r, i) => {
    const path = `${basePath}[${i}]`;
    const name = "name" in r && typeof r.name === "string" ? r.name : undefined;
    // A jump destination revives linear flow: a goto can route a
    // respondent here even when fall-through is dead.
    if (landings.has(i) || (name !== undefined && allGotoTargets.has(name))) {
      live = true;
      deadReason = null;
    }
    deadAt.push(live ? null : deadReason);
    if (r.kind === "terminate" && isUnconditional(getWhen(r))) {
      live = false;
      deadReason = { kind: "terminate", name: name ?? "terminate", path };
    } else if (r.kind === "goto" && isUnconditional(getWhen(r))) {
      const targetIdx = indexByName.get(r.target);
      // Only a forward jump within this sequence yields a bounded dead
      // span (positions between here and the target's). A backward jump,
      // a jump to a page declared earlier or a jump out of this sequence
      // leaves fall-through semantics unclear — abstain rather than risk a
      // false positive.
      if (targetIdx !== undefined && position(targetIdx) > i) {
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

  // Pass 2: judge every step at its position.
  resources.forEach((r, i) => {
    const path = `${basePath}[${i}]`;
    const name = "name" in r && typeof r.name === "string" ? r.name : undefined;
    const isJumpTarget = name !== undefined && allGotoTargets.has(name);
    const page = placed[i];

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

    // Unreachable via flow: its position is inside a dead region opened by
    // an unconditional terminate or goto, and not revived by a jump target.
    const dead = deadAt[position(i)] ?? null;
    if (dead !== null && !isJumpTarget) {
      if (isRespondentFacing(r.kind)) {
        visited.add(path);
        findings.push({
          path,
          level: "low",
          reason: reachReason(name ?? r.kind, dead, page?.page),
          relatedPaths: [dead.path],
        });
      } else if (r.kind === "forEach" || r.kind === "group") {
        visited.add(path);
        findings.push({
          path,
          level: "low",
          reason: reachReason(
            name ?? (r.kind === "group" ? "group" : "loop"),
            dead,
            page?.page,
          ),
          relatedPaths: [dead.path],
        });
      }
    } else if (r.kind === "forEach" || r.kind === "group") {
      // The container is reachable — analyze its body as its own sequence.
      walkSequence(r.body, `${path}.body`, allGotoTargets, findings, visited);
    }
  });
}

function reachReason(name: string, dead: DeadReason, page?: string): string {
  if (page !== undefined) {
    return dead.kind === "terminate"
      ? `\`${name}\` is unreachable: it is on page \`${page}\`, which is declared after the unconditional terminate \`${dead.name}\` that ends the survey for every respondent. A page sits where its \`page\` block is: gate that terminate with a \`when\`, move the page declaration before it, or remove this step.`
      : `\`${name}\` is unreachable: it is on page \`${page}\`, which is declared between the unconditional goto \`${dead.name}\` and its target \`${dead.target}\`, so every respondent skips it. A page sits where its \`page\` block is: add a \`when\` to the goto, re-point it, or move the page declaration out of the skipped range.`;
  }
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

/** What a respondent is shown: a page position of its own unless it names a page. */
function isPresented(kind: Resource["kind"]): boolean {
  return isRespondentFacing(kind) || kind === "group" || kind === "forEach";
}

/** The page a resource names, if any. */
function pageName(r: Resource): string | undefined {
  const page = "page" in r ? r.page : undefined;
  return page !== undefined && typeof page === "object" && page !== null
    ? page.name
    : undefined;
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
