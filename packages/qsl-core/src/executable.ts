import { analyzeAuthoring } from "./authoring";
import type {
  AuthoringAnalysis,
  AuthoringDefinition,
  AuthoringResource,
  AuthoringSelection,
  TerminationReason,
} from "./authoring-types";
import type { Choice, ChoiceValue, Program, Question } from "./schema";
import type { HclParser } from "./compiler";
import {
  parseExpression,
  expressionReferences,
  evaluateExpression,
  type ExpressionNode,
} from "./authoring-expression";
import { parseContent, type ContentPart } from "./content";
import { scan } from "./source";

export interface Terminal {
  kind: "terminate";
  name: string;
  code: string;
  status: "complete" | "screened_out" | "quota_full";
  message: string;
}
export interface ExecutableDefinition {
  profile: "qsl-executable";
  resources: AuthoringResource[];
  predicates: Record<string, ExpressionNode>;
  content: Record<string, Record<string, ContentPart[]>>;
  dependencies: Record<string, string[]>;
  validation: { statesChecked: number; limit: number };
}
export interface ExecutableAnalysis extends AuthoringAnalysis {
  executable?: ExecutableDefinition;
}
const certified = new WeakSet<object>();
export const isExecutableDefinition = (
  value: unknown,
): value is ExecutableDefinition =>
  typeof value === "object" && value !== null && certified.has(value);
export const isSelection = (r: AuthoringResource): r is AuthoringSelection =>
  r.kind === "oneOf" || r.kind === "manyOf";
export const isInput = (
  r: AuthoringResource,
): r is Exclude<
  AuthoringResource,
  { kind: "metadata" | "terminate" | "terminationReason" }
> => !["metadata", "terminate", "terminationReason"].includes(r.kind);
type Answers = ReadonlyMap<string, unknown>;
const own = <T>(record: Record<string, T>, key: string) =>
  Object.hasOwn(record, key) ? record[key] : undefined;

export function enabled(
  plan: ExecutableDefinition,
  name: string,
  answers: Answers,
): boolean {
  const predicate = own(plan.predicates, name);
  return predicate
    ? evaluateExpression(predicate, (n) => answers.get(n)) === true
    : true;
}
/** Choices retain typed codes and displayed source order; upstream routing flags do not migrate. */
export function resolveChoices(
  plan: ExecutableDefinition,
  resource: AuthoringSelection,
  answers: Answers,
): Choice[] {
  if (resource.choices.kind === "static") return resource.choices.choices;
  const name = resource.choices.sourceName;
  const source = plan.resources.find((r) => isSelection(r) && r.name === name);
  if (!source || !isSelection(source))
    throw new Error("Invalid compiled selection source.");
  const values = answers.get(name);
  if (!Array.isArray(values)) return [];
  return resolveChoices(plan, source, answers)
    .filter((c) => values.includes(c.value))
    .map(({ terminate, ...choice }) => choice);
}
function renderContent(
  plan: ExecutableDefinition,
  parts: ContentPart[],
  answers: Answers,
): string {
  return parts
    .map((part) => {
      if (typeof part === "string") return part;
      const answer = answers.get(part.name) ?? null;
      if (part.member === "answered") return String(answer !== null);
      if (answer === null)
        throw new Error(
          `Content requires an answered ${part.name}; guard the consuming question with ${part.name}.answered.`,
        );
      if (Array.isArray(answer) || typeof answer === "object")
        throw new Error("Content requires a scalar answer.");
      if (part.member === "value") return String(answer);
      const source = plan.resources.find(
        (r) => isSelection(r) && r.name === part.name,
      );
      if (!source || !isSelection(source))
        throw new Error("Invalid compiled content source.");
      const label = resolveChoices(plan, source, answers).find(
        (c) => c.value === answer,
      )?.label;
      if (label === undefined)
        throw new Error("Content source has no matching selected label.");
      return label;
    })
    .join("");
}
/** Server-resolved text is plain text. The client uses React text nodes, never HTML injection. */
export function resolveQuestion(
  plan: ExecutableDefinition,
  resource: AuthoringResource,
  answers: Answers,
): Question {
  if (!isInput(resource)) throw new Error("Expected a compiled input.");
  const question = isSelection(resource)
    ? {
        ...resource,
        choices: {
          kind: "static" as const,
          choices: resolveChoices(plan, resource, answers),
        },
      }
    : { ...resource };
  const fields = own(plan.content, resource.name);
  for (const field of ["prompt", "instructions"] as const)
    if (fields?.[field])
      question[field] = renderContent(plan, fields[field], answers);
  if (!question.prompt.trim())
    throw new Error("Every reachable prompt must contain nonempty text.");
  // A maximum is a cap, not a minimum; the subset can legitimately be smaller.
  if (question.kind === "manyOf" && question.max !== undefined)
    question.max = Math.min(question.max, question.choices.choices.length);
  return question;
}
export function terminalFor(
  plan: ExecutableDefinition,
  name: string,
  code: string,
  message?: string,
): Terminal {
  const reason = plan.resources.find(
    (r): r is TerminationReason =>
      r.kind === "terminationReason" && r.name === code,
  );
  if (!reason) throw new Error("Invalid compiled termination reason.");
  return {
    kind: "terminate",
    name,
    code,
    status:
      reason.disposition === "screenOut"
        ? "screened_out"
        : reason.disposition === "overQuota"
          ? "quota_full"
          : "complete",
    message: message ?? "Thank you",
  };
}
export const defaultTerminal = (): Terminal => ({
  kind: "terminate",
  name: "completion",
  code: "complete",
  status: "complete",
  message: "Thank you",
});
export function choiceTerminal(
  plan: ExecutableDefinition,
  question: Question,
  answer: unknown,
): Terminal | undefined {
  if (
    (question.kind !== "oneOf" && question.kind !== "manyOf") ||
    answer === null
  )
    return;
  const values = Array.isArray(answer) ? answer : [answer];
  // Simultaneous flags resolve in authored choice order, independent of submitted array order.
  const first = question.choices.choices.find(
    (c) => c.terminate && values.includes(c.value),
  );
  return first?.terminate
    ? terminalFor(
        plan,
        `${question.name}_term`,
        first.terminate.code,
        first.terminate.message,
      )
    : undefined;
}

function buildPlan(resources: AuthoringResource[]): ExecutableDefinition {
  const predicates: Record<string, ExpressionNode> = Object.create(null);
  const content: Record<string, Record<string, ContentPart[]>> = Object.create(
    null,
  );
  const dependencies: Record<string, string[]> = Object.create(null);
  for (const r of resources) {
    if (r.kind === "metadata" || r.kind === "terminationReason") continue;
    const refs: string[] = [];
    if ("when" in r && r.when !== undefined) {
      const expression = parseExpression(r.when);
      predicates[r.name] = expression;
      refs.push(...expressionReferences(expression));
    }
    if (isSelection(r)) {
      if (r.choices.kind === "fromSelections") refs.push(r.choices.sourceName);
      content[r.name] = {};
      for (const field of ["prompt", "instructions"] as const) {
        if (r[field] === undefined) continue;
        const parts = parseContent(r[field]);
        content[r.name]![field] = parts;
        refs.push(
          ...parts
            .filter(
              (p): p is Exclude<ContentPart, string> => typeof p !== "string",
            )
            .map((p) => p.name),
        );
      }
    }
    dependencies[r.name] = [...new Set(refs)];
  }
  return {
    profile: "qsl-executable",
    resources,
    predicates,
    content,
    dependencies,
    validation: { statesChecked: 0, limit: 20000 },
  };
}
class PathError extends Error {
  constructor(
    readonly resource: string,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
const selectionBounds = (q: Question) =>
  q.kind === "manyOf"
    ? {
        min: Math.max(q.min ?? 0, q.optional ? 0 : 1),
        max: q.max ?? q.choices.choices.length,
      }
    : { min: 1, max: 1 };
/** Enumerates finite valid answers only for inputs that affect subsequent execution. */
function possibleAnswers(q: Question, limit: number): unknown[] {
  if (q.kind !== "oneOf" && q.kind !== "manyOf") return [null];
  const choices = q.choices.choices;
  if (q.kind === "oneOf")
    return [...(q.optional ? [null] : []), ...choices.map((c) => c.value)];
  const { min, max } = selectionBounds(q),
    result: (ChoiceValue[] | null)[] = q.optional ? [null] : [];
  const visit = (index: number, chosen: Choice[]) => {
    if (chosen.length > max) return;
    if (result.length > limit)
      throw new PathError(
        q.name,
        "profile-complexity",
        "The supported profile permits at most 20000 reachable validation steps. Reduce dependent choice combinations.",
      );
    if (index === choices.length) {
      if (chosen.length >= min) result.push(chosen.map((c) => c.value));
      return;
    }
    visit(index + 1, chosen);
    const c = choices[index]!;
    if (
      !chosen.some((c) => c.exclusive) &&
      (!c.exclusive || chosen.length === 0)
    )
      visit(index + 1, [...chosen, c]);
  };
  // Avoid traversing an enormous powerset even when min excludes most leaves.
  if (choices.length > 16)
    throw new PathError(
      q.name,
      "profile-complexity",
      "Dependent multiselects support at most 16 choices; unreferenced static inputs are unaffected.",
    );
  visit(0, []);
  return result;
}
function verifyPaths(plan: ExecutableDefinition) {
  const needed = new Set(Object.values(plan.dependencies).flat());
  let states: Map<string, unknown>[] = [new Map()];
  for (const r of plan.resources) {
    if (r.kind === "metadata" || r.kind === "terminationReason") continue;
    const next: Map<string, unknown>[] = [];
    for (const answers of states) {
      if (++plan.validation.statesChecked > plan.validation.limit)
        throw new PathError(
          r.name,
          "profile-complexity",
          "The supported profile permits at most 20000 reachable validation steps. Reduce dependent choice combinations.",
        );
      try {
        if (!enabled(plan, r.name, answers)) {
          next.push(answers);
          continue;
        }
        if (r.kind === "terminate") continue;
        const q = resolveQuestion(plan, r, answers);
        if (q.kind === "oneOf" || q.kind === "manyOf") {
          const { min, max } = selectionBounds(q);
          const available = Math.max(
            q.choices.choices.filter((c) => !c.exclusive).length,
            q.choices.choices.some((c) => c.exclusive) ? 1 : 0,
          );
          if (
            min > max ||
            (!q.optional && (available < min || !q.choices.choices.length))
          )
            throw new Error(
              "A reachable carry-forward question cannot satisfy its selection bounds. Adjust the source minimum or guard/terminate this path.",
            );
        }
        const hasTermination =
          isSelection(r) &&
          r.choices.kind === "static" &&
          r.choices.choices.some((c) => c.terminate);
        if (!needed.has(r.name) && !hasTermination) {
          next.push(answers);
          continue;
        }
        const options = possibleAnswers(q, plan.validation.limit);
        for (const answer of options) {
          if (++plan.validation.statesChecked > plan.validation.limit)
            throw new PathError(
              r.name,
              "profile-complexity",
              "The supported profile permits at most 20000 reachable validation steps. Reduce dependent choice combinations.",
            );
          if (choiceTerminal(plan, q, answer)) continue;
          const branch = new Map(answers);
          if (needed.has(r.name)) branch.set(r.name, answer);
          next.push(branch);
        }
      } catch (e) {
        if (e instanceof PathError) throw e;
        throw new PathError(r.name, "unreachable-answer", (e as Error).message);
      }
    }
    states = [
      ...new Map(next.map((s) => [JSON.stringify([...s]), s])).values(),
    ];
  }
}
function freeze(value: unknown): void {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
}
export async function analyzeExecutable(
  source: string,
  parser: HclParser,
): Promise<ExecutableAnalysis> {
  if (source.length > 262144 || scan(source).length > 256)
    return {
      blocks: [],
      diagnostics: [
        {
          start: 0,
          end: 0,
          severity: "error",
          code: "profile-complexity",
          message:
            "The executable teaching profile permits 256 Ki characters and 256 resource blocks.",
        },
      ],
    };
  const result = await analyzeAuthoring(source, parser);
  if (!result.definition) return result;
  if (!result.definition.resources.some(isInput))
    return {
      ...result,
      diagnostics: [
        {
          start: 0,
          end: 0,
          severity: "error",
          code: "no-input",
          message: "An executable survey requires at least one input.",
        },
      ],
    };
  const plan = buildPlan(structuredClone(result.definition.resources));
  try {
    verifyPaths(plan);
  } catch (e) {
    if (!(e instanceof PathError)) throw e;
    const b = result.blocks.find((b) => b.name === e.resource);
    return {
      blocks: result.blocks,
      diagnostics: [
        {
          start: b?.kindSpan.start ?? 0,
          end: b?.kindSpan.end ?? 0,
          severity: "error",
          code: e.code,
          message: e.message,
        },
      ],
    };
  }
  freeze(plan);
  certified.add(plan);
  return { ...result, executable: plan };
}
/** Internal legacy API for existing static Program consumers; HCL startup uses analyzeExecutable. */
export function staticExecutionPlan(program: Program): ExecutableDefinition {
  if (
    program.some(
      (r) =>
        ![
          "metadata",
          "oneOf",
          "manyOf",
          "matrix",
          "maxdiffPick",
          "conjointPick",
        ].includes(r.kind) ||
        "when" in r ||
        (isSelection(r) &&
          (r.choices.kind !== "static" ||
            r.choices.choices.some((c) => c.terminate))) ||
        (isInput(r) && /\$\{|%\{/.test(r.prompt + (r.instructions ?? ""))),
    )
  )
    throw new Error(
      "Connected definitions must pass analyzeExecutable before registration.",
    );
  return buildPlan(structuredClone(program));
}
