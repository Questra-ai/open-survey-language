/**
 * Routing narrowing: conditions decided by the routing before them.
 *
 * Every respondent who reaches a position in the survey has passed the
 * routing before it, and that routing is evidence about their answers. A
 * respondent who falls through `skip "Q8ToQ14" { when = Q8.value == 1 }` has
 * `Q8.value != 1`; one who is past a `terminate` was not ended by it; one
 * inside a page met the page's `when`; one past a required question that
 * every path shows has answered it. These are the **facts** at a position.
 *
 * At each `when` of a presented element, `page` and `group`, at the `when`
 * of each `skip` and `terminate`, and at each `validation` rule, the
 * condition is evaluated under every combination of the answers it reads
 * that the facts allow. When it is true for every one, the routing already
 * guarantees it (`condition-always-true`); when it is false for every one,
 * the element is never shown, the skip never jumps, the terminate never ends
 * anyone or the rule refuses every answer (`condition-always-false`).
 *
 * The analysis is sound by construction and silent by default:
 *
 *   - Facts flow forward in document order, which is flow order since a
 *     skip only jumps forward. Where paths join (a skip's destination, the
 *     end of a conditional page or group) only the facts every path carries
 *     are kept. A fact is dropped as soon as the walk passes an element it
 *     reads, since that answer can change there; a loop's body starts each
 *     pass with no fact about its own elements; the elements of a page are
 *     judged with no fact about each other, since they are answered together.
 *   - Only finite, known domains are decided: the choice values of a `radio`
 *     and a `checkbox`, a row of a `radioGrid` and a `checkboxGrid` (literal
 *     rows and columns), `answered` and `presented`, and literal values. A
 *     question with `autoSet`, `default` or `disabled` is not modeled. Every
 *     other read (text, numbers, tables, files, params, vars, picks, loop
 *     passes, `session`) is unknown, and unknown spreads: a condition that is
 *     not decided for some combination is never reported.
 *   - Domains over-approximate what can happen (a hidden choice stays in the
 *     domain, a checkbox may pick any subset), so a verdict over them holds
 *     for every real respondent.
 *   - The work is bounded three ways, and each bound can only make the
 *     analysis quieter. At most `NARROWING_COMBINATION_LIMIT` combinations
 *     are enumerated for one condition: a condition whose own answers have
 *     more is not judged, and a fact that would take the count past it is
 *     left out. At most `NARROWING_STEP_LIMIT` steps (expression nodes
 *     evaluated, over every combination, for the condition and its facts)
 *     are spent on one condition: facts are taken until the next one does
 *     not fit. At most `NARROWING_SURVEY_STEP_LIMIT` steps are spent on the
 *     whole survey: a condition that would go past them is not judged.
 *   - A verdict the condition reaches without any fact (a comparison with a
 *     value that is not a choice, a tautology) is left to the other checks.
 *     A finding names only the facts the verdict needs.
 */
import type { Finding, Program, Resource } from "../resources/index.ts";
import { hasNestedBody } from "../resources/nested-body.ts";
import { SKIP_TARGET_KINDS } from "../resources/skip-targets.ts";
import { resourceKindExposesMember } from "../expressions/members.ts";
import { parseExpression, type Node } from "../expressions/parse.ts";
import { flattenChoices, type ChoiceValue } from "../shared/choice.ts";

/** Most combinations of answers enumerated for one condition. */
export const NARROWING_COMBINATION_LIMIT = 4096;

/**
 * Most steps for one condition. A step is one node of an expression
 * evaluated for one combination; each combination evaluates the condition
 * and every fact, so this caps combinations times their total size.
 */
export const NARROWING_STEP_LIMIT = 262_144;

/** Most steps for one survey; past them, no further condition is judged. */
export const NARROWING_SURVEY_STEP_LIMIT = 33_554_432;

export const CONDITION_ALWAYS_TRUE = "condition-always-true";
export const CONDITION_ALWAYS_FALSE = "condition-always-false";

// ---------------------------------------------------------------------------
// Values and evaluation
// ---------------------------------------------------------------------------

type Primitive = string | number | boolean | null;

/** An evaluated value: unknown, a primitive, an unordered pick set, or a list. */
type Value =
  | { k: "unknown" }
  | { k: "prim"; v: Primitive }
  | { k: "set"; v: ReadonlySet<ChoiceValue> }
  | { k: "list"; v: readonly Primitive[] };

const UNKNOWN: Value = { k: "unknown" };
const prim = (v: Primitive): Value => ({ k: "prim", v });

type Env = (atom: string) => Value | undefined;

/** Same type and value; `null` equals only `null`. Mixed types are undecided. */
function equal(a: Value, b: Value): boolean | undefined {
  if (a.k !== "prim" || b.k !== "prim") return undefined;
  if (a.v === null || b.v === null) return a.v === b.v;
  if (typeof a.v !== typeof b.v) return undefined;
  return a.v === b.v;
}

/** The items of a list or pick set, when all share one type with `probe`. */
function items(
  list: Value,
  probeType: string | undefined,
): { values: readonly Primitive[]; type: string | undefined } | undefined {
  let values: readonly Primitive[];
  if (list.k === "set") values = [...list.v];
  else if (list.k === "list") values = list.v;
  else return undefined;
  let type = probeType;
  for (const value of values) {
    if (value === null) return undefined;
    if (type === undefined) type = typeof value;
    else if (typeof value !== type) return undefined;
  }
  return { values, type };
}

function call(name: string, args: Value[]): Value {
  if (name === "length" && args.length === 1) {
    const list = args[0]!;
    if (list.k === "set") return prim(list.v.size);
    if (list.k === "list") return prim(list.v.length);
    return UNKNOWN;
  }
  if (name === "contains" && args.length === 2) {
    const value = args[1]!;
    if (value.k !== "prim" || value.v === null) return UNKNOWN;
    const list = items(args[0]!, typeof value.v);
    return list ? prim(list.values.includes(value.v)) : UNKNOWN;
  }
  if ((name === "containsAny" || name === "containsAll") && args.length === 2) {
    const list = items(args[0]!, undefined);
    if (!list) return UNKNOWN;
    const wanted = items(args[1]!, list.type);
    if (!wanted) return UNKNOWN;
    return prim(
      name === "containsAny"
        ? wanted.values.some((v) => list.values.includes(v))
        : wanted.values.every((v) => list.values.includes(v)),
    );
  }
  return UNKNOWN;
}

function evaluate(node: Node, env: Env, model: Model): Value {
  switch (node.t) {
    case "lit":
      return prim(node.v);
    case "member": {
      const atom = model.atomOf(node);
      return (atom !== undefined ? env(atom) : undefined) ?? UNKNOWN;
    }
    case "unary": {
      const arg = evaluate(node.arg, env, model);
      if (arg.k !== "prim") return UNKNOWN;
      if (node.op === "!" && typeof arg.v === "boolean") return prim(!arg.v);
      if (node.op === "-" && typeof arg.v === "number") return prim(-arg.v);
      return UNKNOWN;
    }
    case "bin": {
      const left = evaluate(node.left, env, model);
      const right = evaluate(node.right, env, model);
      if (node.op === "==" || node.op === "!=") {
        const same = equal(left, right);
        if (same === undefined) return UNKNOWN;
        return prim(node.op === "==" ? same : !same);
      }
      if (
        left.k !== "prim" ||
        right.k !== "prim" ||
        typeof left.v !== "number" ||
        typeof right.v !== "number"
      )
        return UNKNOWN;
      switch (node.op) {
        case "<":
          return prim(left.v < right.v);
        case "<=":
          return prim(left.v <= right.v);
        case ">":
          return prim(left.v > right.v);
        case ">=":
          return prim(left.v >= right.v);
        default:
          return UNKNOWN;
      }
    }
    case "log": {
      // Three-valued: a decided operand settles the whole only when every
      // other operand is a boolean or unknown.
      const values = node.children.map((child) => evaluate(child, env, model));
      if (
        values.some((v) => v.k !== "unknown" && !isBool(v)) // text, lists, null
      )
        return UNKNOWN;
      const settle = node.op === "&&" ? false : true;
      if (values.some((v) => v.k === "prim" && v.v === settle))
        return prim(settle);
      if (values.every((v) => v.k === "prim")) return prim(!settle);
      return UNKNOWN;
    }
    case "cond": {
      const test = evaluate(node.test, env, model);
      if (test.k === "prim" && typeof test.v === "boolean")
        return evaluate(test.v ? node.cons : node.alt, env, model);
      if (test.k !== "unknown") return UNKNOWN;
      const a = evaluate(node.cons, env, model);
      const b = evaluate(node.alt, env, model);
      return equal(a, b) === true ? a : UNKNOWN;
    }
    case "arr": {
      const values: Primitive[] = [];
      for (const item of node.items) {
        const value = evaluate(item, env, model);
        if (value.k !== "prim") return UNKNOWN;
        values.push(value.v);
      }
      return { k: "list", v: values };
    }
    case "call":
      return node.callee.t === "ident"
        ? call(
            node.callee.name,
            node.args.map((arg) => evaluate(arg, env, model)),
          )
        : UNKNOWN;
    default:
      return UNKNOWN;
  }
}

function isBool(v: Value): boolean {
  return v.k === "prim" && typeof v.v === "boolean";
}

/** True or false when decided, else undefined. */
function truth(node: Node, env: Env, model: Model): boolean | undefined {
  const value = evaluate(node, env, model);
  return value.k === "prim" && typeof value.v === "boolean"
    ? value.v
    : undefined;
}

// ---------------------------------------------------------------------------
// The model: which reads have a finite, known domain
// ---------------------------------------------------------------------------

/** A question whose answer is not only what the respondent picks. */
function setOtherwise(r: Resource): boolean {
  const fields = r as {
    autoSet?: unknown;
    default?: unknown;
    disabled?: unknown;
  };
  return (
    fields.autoSet !== undefined ||
    fields.default !== undefined ||
    fields.disabled !== undefined
  );
}

type StaticEntries = { kind: "static"; choices: ReadonlyArray<unknown> };

function staticValues(
  source: unknown,
): { value: ChoiceValue; when?: string; terminate?: unknown }[] | undefined {
  const s = source as StaticEntries | { kind: string } | undefined;
  if (!s || s.kind !== "static") return undefined;
  return flattenChoices(
    (s as StaticEntries).choices as ReadonlyArray<{ value: ChoiceValue }>,
  ) as { value: ChoiceValue; when?: string; terminate?: unknown }[];
}

function subsets(values: readonly ChoiceValue[]): Value[] {
  const out: Value[] = [];
  for (let mask = 0; mask < 1 << values.length; mask++) {
    const picked = new Set<ChoiceValue>();
    values.forEach((value, i) => {
      if (mask & (1 << i)) picked.add(value);
    });
    out.push({ k: "set", v: picked });
  }
  return out;
}

/** Largest pick list enumerated: 2^12 subsets already reach the limit. */
const MAX_SUBSET_CHOICES = 12;

class Model {
  readonly byName = new Map<string, Resource>();
  /** Two elements share a name, so a read is ambiguous. */
  duplicate = false;
  private readonly atoms = new WeakMap<Node, string | null>();
  private readonly domains = new Map<string, Value[] | null>();

  constructor(program: Program) {
    const visit = (rs: ReadonlyArray<Resource>): void => {
      for (const r of rs) {
        const name = nameOf(r);
        if (name !== undefined) {
          if (this.byName.has(name)) this.duplicate = true;
          else this.byName.set(name, r);
        }
        if (hasNestedBody(r)) visit(r.body);
      }
    };
    visit(program);
  }

  /** The answer read by `node` when it has a finite, known domain. */
  atomOf(node: Node): string | undefined {
    const cached = this.atoms.get(node);
    if (cached !== undefined) return cached ?? undefined;
    const atom = this.resolve(node);
    this.atoms.set(node, atom ?? null);
    return atom;
  }

  private resolve(node: Node): string | undefined {
    if (node.t !== "member") return undefined;
    if (node.obj.t === "ident" && !node.computed) {
      const r = this.byName.get(node.obj.name);
      if (!r) return undefined;
      const atom = `${node.obj.name}.${node.prop}`;
      return this.domain(atom) ? atom : undefined;
    }
    // A grid row: `G.value["row"]`, `G.value[1]` or `G.value.row`.
    const inner = node.obj;
    if (
      inner.t === "member" &&
      inner.obj.t === "ident" &&
      !inner.computed &&
      inner.prop === "value"
    ) {
      let key: Primitive;
      if (!node.computed) key = node.prop;
      else if (node.computedKey?.t === "lit") key = node.computedKey.v;
      else return undefined;
      const atom = `${inner.obj.name}.value[${JSON.stringify(key)}]`;
      return this.domain(atom) ? atom : undefined;
    }
    return undefined;
  }

  /** Every value the atom can hold, or undefined when it is not modeled. */
  domain(atom: string): Value[] | undefined {
    if (!this.domains.has(atom)) this.domains.set(atom, this.build(atom));
    return this.domains.get(atom) ?? undefined;
  }

  private build(atom: string): Value[] | null {
    const plain = /^([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(
      atom,
    );
    const row = /^([A-Za-z_][A-Za-z0-9_]*)\.value\[(.*)\]$/.exec(atom);
    const r = this.byName.get((plain ?? row)?.[1] ?? "");
    if (!r) return null;
    if (plain) {
      const member = plain[2]!;
      if (member === "answered" || member === "presented")
        return resourceKindExposesMember(r.kind, member)
          ? [prim(true), prim(false)]
          : null;
      if (member !== "value" || setOtherwise(r)) return null;
      if (r.kind === "radio") {
        const values = staticValues(r.choices);
        return values
          ? [...values.map((c) => prim(c.value)), prim(null)]
          : null;
      }
      if (r.kind === "checkbox") {
        const values = staticValues(r.choices);
        if (!values || values.length > MAX_SUBSET_CHOICES) return null;
        return [...subsets(values.map((c) => c.value)), prim(null)];
      }
      return null;
    }
    if (!row || setOtherwise(r)) return null;
    if (r.kind !== "radioGrid" && r.kind !== "checkboxGrid") return null;
    const rows = staticValues(r.rows);
    const columns = staticValues(r.columns);
    if (!rows || !columns) return null;
    const key = JSON.parse(row[2]!) as Primitive;
    if (!rows.some((entry) => entry.value === key)) return null;
    const values = columns.map((c) => c.value);
    if (r.kind === "radioGrid") return [...values.map(prim), prim(null)];
    if (values.length > MAX_SUBSET_CHOICES) return null;
    return [...subsets(values), prim(null)];
  }
}

// ---------------------------------------------------------------------------
// Facts and states
// ---------------------------------------------------------------------------

type Source =
  | { kind: "skip"; name: string; path: string }
  | { kind: "jump"; name: string; path: string }
  | { kind: "terminate"; name: string; path: string }
  | { kind: "container"; of: "page" | "group"; name: string; path: string }
  | { kind: "asked"; name: string; path: string; answered: boolean }
  | { kind: "choice"; name: string; path: string; value: ChoiceValue }
  | { kind: "own"; name: string; path: string };

type Fact = {
  key: string;
  node: Node;
  /** Whether `node` is true (or false) for everyone the fact covers. */
  holds: boolean;
  /** Every name the condition reads; passing one of them drops the fact. */
  reads: ReadonlySet<string>;
  /** Modeled answers the condition reads. */
  atoms: readonly string[];
  source: Source;
};

/** Facts by key; `null` is a position no respondent reaches. */
type State = ReadonlyMap<string, Fact> | null;

const EMPTY: State = new Map();

function meet(a: State, b: State): State {
  if (a === null) return b;
  if (b === null) return a;
  const out = new Map<string, Fact>();
  for (const [key, fact] of a) if (b.has(key)) out.set(key, fact);
  return out;
}

function add(state: State, fact: Fact | undefined): State {
  if (state === null || fact === undefined) return state;
  const out = new Map(state);
  out.set(fact.key, fact);
  return out;
}

function kill(state: State, names: ReadonlySet<string>): State {
  if (state === null || names.size === 0) return state;
  let out: Map<string, Fact> | undefined;
  for (const [key, fact] of state)
    for (const name of fact.reads)
      if (names.has(name)) {
        out ??= new Map(state);
        out.delete(key);
        break;
      }
  return out ?? state;
}

function readsOf(node: Node, out = new Set<string>()): Set<string> {
  switch (node.t) {
    case "ident":
      out.add(node.name);
      break;
    case "member":
      readsOf(node.obj, out);
      if (node.computedKey) readsOf(node.computedKey, out);
      break;
    case "call":
      node.args.forEach((arg) => readsOf(arg, out));
      break;
    case "unary":
      readsOf(node.arg, out);
      break;
    case "bin":
      readsOf(node.left, out);
      readsOf(node.right, out);
      break;
    case "log":
      node.children.forEach((child) => readsOf(child, out));
      break;
    case "cond":
      readsOf(node.test, out);
      readsOf(node.cons, out);
      readsOf(node.alt, out);
      break;
    case "arr":
      node.items.forEach((item) => readsOf(item, out));
      break;
    case "obj":
      node.entries.forEach(([, value]) => readsOf(value, out));
      break;
    case "arrow":
      readsOf(node.body, out);
      break;
    case "listFor":
      readsOf(node.source, out);
      readsOf(node.body, out);
      if (node.filter) readsOf(node.filter, out);
      break;
    case "objectFor":
      readsOf(node.source, out);
      readsOf(node.keyExpr, out);
      readsOf(node.valueExpr, out);
      if (node.filter) readsOf(node.filter, out);
      break;
    case "tpl":
      node.exprs.forEach((expr) => readsOf(expr, out));
      break;
    default:
      break;
  }
  return out;
}

const sizes = new WeakMap<Node, number>();

/** The number of nodes in an expression: the most steps one evaluation takes. */
function sizeOf(node: Node): number {
  let size = sizes.get(node);
  if (size === undefined) {
    size = 1;
    const add = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(add);
      else if (value && typeof value === "object" && "t" in value)
        size! += sizeOf(value as Node);
    };
    Object.values(node).forEach(add);
    sizes.set(node, size);
  }
  return size;
}

/** Modeled answers `node` reads, outside comprehensions and functions. */
function atomsOf(
  node: Node,
  model: Model,
  out = new Set<string>(),
): Set<string> {
  const atom = model.atomOf(node);
  if (atom !== undefined) {
    out.add(atom);
    return out;
  }
  switch (node.t) {
    case "member":
      atomsOf(node.obj, model, out);
      break;
    case "call":
      node.args.forEach((arg) => atomsOf(arg, model, out));
      break;
    case "unary":
      atomsOf(node.arg, model, out);
      break;
    case "bin":
      atomsOf(node.left, model, out);
      atomsOf(node.right, model, out);
      break;
    case "log":
      node.children.forEach((child) => atomsOf(child, model, out));
      break;
    case "cond":
      atomsOf(node.test, model, out);
      atomsOf(node.cons, model, out);
      atomsOf(node.alt, model, out);
      break;
    case "arr":
      node.items.forEach((item) => atomsOf(item, model, out));
      break;
    default:
      break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Deciding a condition
// ---------------------------------------------------------------------------

type Verdict = "true" | "false" | "undecided" | "unreached";

type Overrides = ReadonlyMap<string, Value[] | null>;

function domainOf(
  atom: string,
  model: Model,
  overrides: Overrides,
): Value[] | undefined {
  if (overrides.has(atom)) return overrides.get(atom) ?? undefined;
  return model.domain(atom);
}

function combinations(
  atoms: Iterable<string>,
  model: Model,
  overrides: Overrides,
): number {
  let count = 1;
  for (const atom of atoms)
    count *= domainOf(atom, model, overrides)?.length ?? 1;
  return count;
}

/** A verdict, and the facts it rests on. */
type Assessment = { verdict: Verdict; needed: Fact[] };

const UNDECIDED: Assessment = { verdict: "undecided", needed: [] };

/**
 * Evaluate `condition` for every combination of the answers it and the
 * facts read, keeping the combinations no fact rules out. For a verdict,
 * also find the facts it needs: each combination that would overturn it
 * must stay ruled out. Facts are dropped latest first while that holds.
 *
 * The cost is one evaluation of the condition and of each fact per
 * combination, which the caller keeps within `NARROWING_STEP_LIMIT`.
 */
function assess(
  condition: Node,
  conditionAtoms: ReadonlySet<string>,
  facts: readonly Fact[],
  model: Model,
  overrides: Overrides,
): Assessment {
  const atoms = new Set(conditionAtoms);
  for (const fact of facts) for (const atom of fact.atoms) atoms.add(atom);
  const names: string[] = [];
  const domains: Value[][] = [];
  for (const atom of atoms) {
    const domain = domainOf(atom, model, overrides);
    if (!domain) continue;
    names.push(atom);
    domains.push(domain);
  }
  if (combinations(names, model, overrides) > NARROWING_COMBINATION_LIMIT)
    return UNDECIDED;
  const current = new Map<string, Value>();
  const env: Env = (atom) => current.get(atom);
  const index = domains.map(() => 0);
  // Each combination some fact rules out: its value, and the facts that do.
  const ruledOut: Array<{ value: boolean | undefined; by: number[] }> = [];
  let seenTrue = false;
  let seenFalse = false;
  for (;;) {
    names.forEach((atom, i) => current.set(atom, domains[i]![index[i]!]!));
    const value = truth(condition, env, model);
    const by: number[] = [];
    facts.forEach((fact, i) => {
      if (truth(fact.node, env, model) === !fact.holds) by.push(i);
    });
    if (by.length > 0) ruledOut.push({ value, by });
    else {
      if (value === undefined) return UNDECIDED;
      if (value) seenTrue = true;
      else seenFalse = true;
      if (seenTrue && seenFalse) return UNDECIDED;
    }
    let i = 0;
    for (; i < index.length; i++) {
      index[i]! += 1;
      if (index[i]! < domains[i]!.length) break;
      index[i] = 0;
    }
    if (i === index.length) break;
  }
  if (!seenTrue && !seenFalse) return { verdict: "unreached", needed: [] };
  const verdict = seenTrue;
  // The combinations that would overturn the verdict, and for each fact the
  // ones it rules out; a fact can go when each of those stays ruled out.
  const against = ruledOut.filter((c) => c.value !== verdict);
  const covering = against.map((c) => c.by.length);
  const covers: number[][] = facts.map(() => []);
  against.forEach((c, j) => {
    for (const i of c.by) covers[i]!.push(j);
  });
  const keep = facts.map(() => true);
  for (let i = facts.length - 1; i >= 0; i--) {
    if (covers[i]!.some((j) => covering[j]! < 2)) continue;
    keep[i] = false;
    for (const j of covers[i]!) covering[j]! -= 1;
  }
  return {
    verdict: verdict ? "true" : "false",
    needed: facts.filter((_, i) => keep[i]),
  };
}

// ---------------------------------------------------------------------------
// The walk
// ---------------------------------------------------------------------------

type Subject =
  | { kind: "when"; resource: Resource }
  | { kind: "skip"; name: string }
  | { kind: "terminate"; name: string }
  | { kind: "validation"; name: string }
  | { kind: "confirmation"; name: string };

type Context = {
  model: Model;
  findings: Finding[];
  visited: Set<string>;
  pending: Array<{ landing: Resource; state: State }>;
  pathOf: Map<Resource, string>;
  parentOf: Map<Resource, Resource | undefined>;
  parsed: Map<string, Node | null>;
  /** Steps left for the rest of the survey. */
  budget: number;
};

export function checkNarrowing(
  program: Program,
  findings: Finding[],
  visited: Set<string>,
): void {
  const model = new Model(program);
  // Duplicate names are already errors, and leave a read ambiguous.
  if (model.duplicate) return;
  const ctx: Context = {
    model,
    findings,
    visited,
    pending: [],
    pathOf: new Map(),
    parentOf: new Map(),
    parsed: new Map(),
    budget: NARROWING_SURVEY_STEP_LIMIT,
  };
  const index = (
    rs: ReadonlyArray<Resource>,
    base: string,
    parent: Resource | undefined,
  ): void =>
    rs.forEach((r, i) => {
      const path = `${base}[${i}]`;
      ctx.pathOf.set(r, path);
      ctx.parentOf.set(r, parent);
      if (hasNestedBody(r)) index(r.body, `${path}.body`, r);
    });
  index(program, "program", undefined);
  walk(program, "program", EMPTY, ctx);
}

function nameOf(r: Resource): string | undefined {
  return "name" in r && typeof r.name === "string" ? r.name : undefined;
}

function whenOf(r: Resource): string | undefined {
  return "when" in r && typeof r.when === "string" ? r.when : undefined;
}

function namesWithin(r: Resource, out = new Set<string>()): Set<string> {
  const name = nameOf(r);
  if (name !== undefined) out.add(name);
  if (hasNestedBody(r)) for (const child of r.body) namesWithin(child, out);
  return out;
}

function parse(ctx: Context, text: string): Node | undefined {
  if (!ctx.parsed.has(text)) {
    const parsed = parseExpression(text, { preserveComputedKeys: true });
    ctx.parsed.set(text, parsed.ok ? parsed.node : null);
  }
  return ctx.parsed.get(text) ?? undefined;
}

/** A literal `true` or `false`, which other checks already judge. */
function literal(node: Node | undefined): boolean | undefined {
  return node?.t === "lit" && typeof node.v === "boolean" ? node.v : undefined;
}

function fact(
  ctx: Context,
  node: Node,
  holds: boolean,
  source: Source,
  key: string,
): Fact {
  return {
    key,
    node,
    holds,
    reads: readsOf(node),
    atoms: [...atomsOf(node, ctx.model)],
    source,
  };
}

/** The fact a condition gives, as written at `path`. */
function conditionFact(
  ctx: Context,
  node: Node,
  holds: boolean,
  source: Source,
): Fact {
  return fact(
    ctx,
    node,
    holds,
    source,
    `${source.kind}:${source.path}:${holds}`,
  );
}

/** Drop facts that read `names` here and in every jump still in flight. */
function pass(ctx: Context, state: State, names: ReadonlySet<string>): State {
  for (const entry of ctx.pending) entry.state = kill(entry.state, names);
  return kill(state, names);
}

function arrive(ctx: Context, r: Resource): State {
  let state: State = null;
  ctx.pending = ctx.pending.filter((entry) => {
    if (entry.landing !== r) return true;
    state = meet(state, entry.state);
    return false;
  });
  return state;
}

function walk(
  rs: ReadonlyArray<Resource>,
  base: string,
  entry: State,
  ctx: Context,
): State {
  let state = entry;
  rs.forEach((r, i) => {
    state = meet(state, arrive(ctx, r));
    state = visit(r, `${base}[${i}]`, state, ctx);
  });
  return state;
}

function visit(r: Resource, path: string, state: State, ctx: Context): State {
  switch (r.kind) {
    case "skip":
      return visitSkip(r, path, state, ctx);
    case "terminate":
      return visitTerminate(r, path, state, ctx);
    case "page":
      return visitPage(r, path, state, ctx);
    case "group":
      return visitGroup(r, path, state, ctx);
    case "forEach":
      return visitLoop(r, path, state, ctx);
    default:
      return visitLeaf(r, path, state, ctx);
  }
}

/** The position a skip to `name` lands on: the target, or its page. */
function landingOf(ctx: Context, name: string): Resource | undefined {
  let target = ctx.model.byName.get(name);
  if (!target || !SKIP_TARGET_KINDS.has(target.kind)) return undefined;
  for (let up = ctx.parentOf.get(target); up; up = ctx.parentOf.get(up))
    if (up.kind === "page") target = up;
  return target;
}

function loopAround(ctx: Context, r: Resource): Resource | undefined {
  for (let up = ctx.parentOf.get(r); up; up = ctx.parentOf.get(up))
    if (up.kind === "forEach") return up;
  return undefined;
}

function jump(ctx: Context, skip: Resource, to: string, state: State): void {
  const landing = landingOf(ctx, to);
  if (!landing || state === null) return;
  // A jump into or out of a loop body: only what holds without any fact.
  const same = loopAround(ctx, skip) === loopAround(ctx, landing);
  ctx.pending.push({ landing, state: same ? state : EMPTY });
}

function visitSkip(
  r: Extract<Resource, { kind: "skip" }>,
  path: string,
  state: State,
  ctx: Context,
): State {
  const node = r.when === undefined ? undefined : parse(ctx, r.when);
  const constant = r.when === undefined ? true : literal(node);
  if (state !== null && node && constant === undefined)
    judge(node, `${path}.when`, state, { kind: "skip", name: r.name }, ctx);
  if (constant === true || (r.when !== undefined && !node)) {
    // Always jumps, or a condition that cannot be read: the jump carries
    // what holds here, and falling through carries nothing more.
    jump(ctx, r, r.to, state);
    return constant === true ? null : state;
  }
  if (constant === false || !node) return state;
  const source: Source = { kind: "skip", name: r.name, path };
  jump(
    ctx,
    r,
    r.to,
    add(state, conditionFact(ctx, node, true, { ...source, kind: "jump" })),
  );
  return add(state, conditionFact(ctx, node, false, source));
}

function visitTerminate(
  r: Extract<Resource, { kind: "terminate" }>,
  path: string,
  state: State,
  ctx: Context,
): State {
  if (r.when === undefined) return null;
  const node = parse(ctx, r.when);
  const constant = literal(node);
  if (!node) return state;
  if (constant === true) return null;
  if (constant === false) return state;
  if (state !== null)
    judge(
      node,
      `${path}.when`,
      state,
      { kind: "terminate", name: r.name },
      ctx,
    );
  return add(
    state,
    conditionFact(ctx, node, false, { kind: "terminate", name: r.name, path }),
  );
}

/**
 * The state inside a conditional container, and the state of those who
 * pass it by. A literal `false` lets no one in; a literal `true` lets
 * everyone in.
 */
function gate(
  r: Resource & { name: string },
  of: "page" | "group",
  path: string,
  state: State,
  ctx: Context,
): { inside: State; around: State } {
  const when = whenOf(r);
  if (when === undefined) return { inside: state, around: null };
  const node = parse(ctx, when);
  const constant = literal(node);
  if (!node) return { inside: state, around: state };
  if (constant === true) return { inside: state, around: null };
  if (constant === false) return { inside: null, around: state };
  if (state !== null)
    judge(node, `${path}.when`, state, { kind: "when", resource: r }, ctx);
  const source: Source = { kind: "container", of, name: r.name, path };
  return {
    inside: add(state, conditionFact(ctx, node, true, source)),
    around: add(state, conditionFact(ctx, node, false, source)),
  };
}

function visitPage(
  r: Extract<Resource, { kind: "page" }>,
  path: string,
  state: State,
  ctx: Context,
): State {
  const names = namesWithin(r);
  const { inside, around } = gate(r, "page", path, state, ctx);
  // The elements of a page are answered together: none is evidence about
  // another while the page is open.
  const open = pass(ctx, inside, names);
  const gens: Fact[] = [];
  judgeOnPage(r.body, `${path}.body`, open, true, gens, ctx);
  let shown = open;
  for (const g of gens) shown = add(shown, g);
  return meet(shown, kill(around, names));
}

/** Judge each element of a page; collect what holds once the page is done. */
function judgeOnPage(
  rs: ReadonlyArray<Resource>,
  base: string,
  state: State,
  shown: boolean,
  gens: Fact[],
  ctx: Context,
): void {
  rs.forEach((r, i) => {
    const path = `${base}[${i}]`;
    if (r.kind === "group") {
      const { inside } = gate(r, "group", path, state, ctx);
      judgeOnPage(
        r.body,
        `${path}.body`,
        inside,
        shown && whenOf(r) === undefined,
        gens,
        ctx,
      );
      return;
    }
    if (r.kind === "skip" || r.kind === "terminate") {
      // Not allowed on a page; already an error. Claim nothing about it.
      if (r.kind === "skip") jump(ctx, r, r.to, EMPTY);
      return;
    }
    if (hasNestedBody(r)) return;
    if (state !== null) judgeLeaf(r, path, state, ctx);
    gens.push(...choiceExits(r, path, ctx));
    if (shown) gens.push(...askedOfAll(r, path, ctx));
  });
}

function visitGroup(
  r: Extract<Resource, { kind: "group" }>,
  path: string,
  state: State,
  ctx: Context,
): State {
  const names = namesWithin(r);
  const { inside, around } = gate(r, "group", path, state, ctx);
  if (r.randomize !== true)
    return meet(walk(r.body, `${path}.body`, inside, ctx), kill(around, names));
  // Shuffled: any sibling may come first, so each child starts with no
  // fact about the group, and none of them carries one past it.
  const open = pass(ctx, inside, names);
  let after: State = open;
  r.body.forEach((child, i) => {
    const entry = meet(open, arrive(ctx, child));
    after = meet(
      after,
      kill(visit(child, `${path}.body[${i}]`, entry, ctx), names),
    );
  });
  return meet(after, kill(around, names));
}

function visitLoop(
  r: Extract<Resource, { kind: "forEach" }>,
  path: string,
  state: State,
  ctx: Context,
): State {
  const names = namesWithin(r);
  // Each pass starts with no fact about the body's own elements.
  const entry = pass(ctx, state, names);
  const end = walk(r.body, `${path}.body`, entry, ctx);
  return meet(entry, kill(end, names));
}

function visitLeaf(
  r: Resource,
  path: string,
  state: State,
  ctx: Context,
): State {
  if (state !== null) judgeLeaf(r, path, state, ctx);
  const name = nameOf(r);
  let after = name === undefined ? state : pass(ctx, state, new Set([name]));
  for (const g of choiceExits(r, path, ctx)) after = add(after, g);
  for (const g of askedOfAll(r, path, ctx)) after = add(after, g);
  return after;
}

/** A presented element's `when` and validation rules. */
function judgeLeaf(
  r: Resource,
  path: string,
  state: State,
  ctx: Context,
): void {
  const when = whenOf(r);
  const node = when === undefined ? undefined : parse(ctx, when);
  if (node && literal(node) === undefined && SKIP_TARGET_KINDS.has(r.kind))
    judge(node, `${path}.when`, state, { kind: "when", resource: r }, ctx);
  judgeValidation(r, path, state, ctx);
}

const member = (name: string, prop: string): Node => ({
  t: "member",
  obj: { t: "ident", name },
  prop,
  computed: false,
});

/** Questions a respondent must answer when shown, unless `optional`. */
const REQUIRED_KINDS: ReadonlySet<Resource["kind"]> = new Set([
  "text",
  "number",
  "date",
  "time",
  "textList",
  "numberList",
  "radio",
  "checkbox",
  "radioGrid",
  "checkboxGrid",
  "numberGrid",
  "textGrid",
]);

/**
 * What holds after a presented element that everyone reaching it is shown:
 * it was presented and, when required, answered, with a picked value.
 */
function askedOfAll(r: Resource, path: string, ctx: Context): Fact[] {
  const name = nameOf(r);
  if (
    name === undefined ||
    !(REQUIRED_KINDS.has(r.kind) || r.kind === "display")
  )
    return [];
  if (whenOf(r) !== undefined) return [];
  const fields = r as {
    autoSet?: unknown;
    disabled?: unknown;
    optional?: boolean;
    choices?: unknown;
    rows?: unknown;
    columns?: unknown;
  };
  if (fields.autoSet !== undefined) return [];
  // A choice question or grid with nothing it always shows may show nothing.
  const visible = (source: unknown) =>
    staticValues(source)?.some((entry) => entry.when === undefined) ?? false;
  if ((r.kind === "radio" || r.kind === "checkbox") && !visible(fields.choices))
    return [];
  if (
    (r.kind === "radioGrid" || r.kind === "checkboxGrid") &&
    !(visible(fields.rows) && visible(fields.columns))
  )
    return [];
  if (
    (r.kind === "numberGrid" || r.kind === "textGrid") &&
    !visible(fields.rows)
  )
    return [];
  const out: Fact[] = [];
  const gen = (node: Node, what: string, answered: boolean) =>
    out.push(
      fact(
        ctx,
        node,
        true,
        { kind: "asked", name, path, answered },
        `asked:${path}:${what}`,
      ),
    );
  if (resourceKindExposesMember(r.kind, "presented"))
    gen(member(name, "presented"), "presented", false);
  const required =
    REQUIRED_KINDS.has(r.kind) &&
    fields.optional !== true &&
    fields.disabled === undefined;
  if (!required) return out;
  gen(member(name, "answered"), "answered", true);
  if (ctx.model.domain(`${name}.value`))
    gen(
      {
        t: "bin",
        op: "!=",
        left: member(name, "value"),
        right: { t: "lit", v: null },
      },
      "value",
      true,
    );
  if (r.kind === "radioGrid" || r.kind === "checkboxGrid")
    for (const row of staticValues(fields.rows) ?? []) {
      if (row.when !== undefined) continue;
      const cell: Node = {
        t: "member",
        obj: member(name, "value"),
        prop: String(row.value),
        computed: true,
        computedKey: { t: "lit", v: row.value },
      };
      if (ctx.model.atomOf(cell) === undefined) continue;
      gen(
        { t: "bin", op: "!=", left: cell, right: { t: "lit", v: null } },
        `value[${JSON.stringify(row.value)}]`,
        true,
      );
    }
  return out;
}

/** Picking a choice that ends the survey: no one past it picked it. */
function choiceExits(r: Resource, path: string, ctx: Context): Fact[] {
  const name = nameOf(r);
  if (name === undefined || (r.kind !== "radio" && r.kind !== "checkbox"))
    return [];
  if (!ctx.model.domain(`${name}.value`)) return [];
  return (staticValues(r.choices) ?? [])
    .filter((choice) => choice.terminate !== undefined)
    .map((choice) => {
      const lit: Node = { t: "lit", v: choice.value };
      const node: Node =
        r.kind === "radio"
          ? { t: "bin", op: "!=", left: member(name, "value"), right: lit }
          : {
              t: "unary",
              op: "!",
              arg: {
                t: "call",
                callee: { t: "ident", name: "contains" },
                args: [member(name, "value"), lit],
              },
            };
      return fact(
        ctx,
        node,
        true,
        { kind: "choice", name, path, value: choice.value },
        `choice:${path}:${JSON.stringify(choice.value)}`,
      );
    });
}

/**
 * Each validation or confirmation rule reads the proposed answer, which is
 * new: no fact about the element itself applies, the element's own `when`
 * holds, and a required answer is never empty.
 */
function judgeValidation(
  r: Resource,
  path: string,
  state: State,
  ctx: Context,
) {
  const rules = (r as { validation?: { expression: string }[] }).validation;
  const confirmations = (r as { confirmation?: { when: string }[] })
    .confirmation;
  const name = nameOf(r);
  if ((!rules?.length && !confirmations?.length) || name === undefined) return;
  let own = kill(state, new Set([name]));
  const when = whenOf(r);
  const whenNode = when === undefined ? undefined : parse(ctx, when);
  if (whenNode && literal(whenNode) === undefined)
    own = add(
      own,
      conditionFact(ctx, whenNode, true, { kind: "own", name, path }),
    );
  const overrides = new Map<string, Value[] | null>([
    [`${name}.answered`, null],
    [`${name}.presented`, null],
  ]);
  const value = ctx.model.domain(`${name}.value`);
  const required = (r as { optional?: boolean }).optional !== true;
  if (value && required)
    overrides.set(
      `${name}.value`,
      value.filter((v) => !(v.k === "prim" && v.v === null)),
    );
  rules?.forEach((rule, i) => {
    const node = parse(ctx, rule.expression);
    if (!node || literal(node) !== undefined) return;
    judge(
      node,
      `${path}.validation[${i}].expression`,
      own,
      { kind: "validation", name },
      ctx,
      overrides,
    );
  });
  confirmations?.forEach((rule, i) => {
    const node = parse(ctx, rule.when);
    if (!node || literal(node) !== undefined) return;
    judge(
      node,
      `${path}.confirmation[${i}].when`,
      own,
      { kind: "confirmation", name },
      ctx,
      overrides,
    );
  });
}

// ---------------------------------------------------------------------------
// Judging and reporting
// ---------------------------------------------------------------------------

function judge(
  condition: Node,
  path: string,
  state: State,
  subject: Subject,
  ctx: Context,
  overrides: Overrides = new Map(),
): void {
  if (state === null) return;
  const model = ctx.model;
  const known = (atom: string) =>
    domainOf(atom, model, overrides) !== undefined;
  const conditionAtoms = new Set([...atomsOf(condition, model)].filter(known));
  if (conditionAtoms.size === 0) return;
  if (
    combinations(conditionAtoms, model, overrides) > NARROWING_COMBINATION_LIMIT
  )
    return;

  // The facts that share an answer with the condition, directly or through
  // another fact, while the combinations and the steps stay within their
  // limits.
  const atoms = new Set(conditionAtoms);
  let count = combinations(atoms, model, overrides);
  let size = sizeOf(condition);
  // Not even the smallest fact fits in what is left of the survey's steps.
  if (count * (size + 1) > ctx.budget) return;
  const relevant: Fact[] = [];
  const taken = new Set<Fact>();
  // Once a fact does not fit in the steps, the gathering stops: each fact
  // taken adds to the steps of every combination.
  let room = true;
  for (let grew = true; grew && room;) {
    grew = false;
    for (const f of state.values()) {
      if (taken.has(f) || !f.atoms.some((a) => atoms.has(a))) continue;
      const added = [...new Set(f.atoms)].filter(
        (a) => known(a) && !atoms.has(a),
      );
      const wider = count * combinations(added, model, overrides);
      if (wider > NARROWING_COMBINATION_LIMIT) continue;
      const larger = size + sizeOf(f.node);
      if (wider * larger > NARROWING_STEP_LIMIT) {
        room = false;
        break;
      }
      relevant.push(f);
      taken.add(f);
      for (const a of added) atoms.add(a);
      count = wider;
      size = larger;
      grew = true;
    }
  }
  if (relevant.length === 0) return;
  // The survey as a whole has a budget too; past it, nothing more is judged.
  const cost = count * size;
  if (cost > ctx.budget) return;
  ctx.budget -= cost;

  const { verdict, needed } = assess(
    condition,
    conditionAtoms,
    relevant,
    model,
    overrides,
  );
  if (verdict !== "true" && verdict !== "false") return;
  if (needed.length === 0) return;

  ctx.visited.add(path);
  ctx.findings.push({
    path,
    level: "medium",
    code: verdict === "true" ? CONDITION_ALWAYS_TRUE : CONDITION_ALWAYS_FALSE,
    reason: message(subject, verdict === "true", needed),
    relatedPaths: [...new Set(needed.map((f) => f.source.path))],
  });
}

function label(r: Resource): string {
  const name = nameOf(r) ?? r.kind;
  return r.kind === "page" || r.kind === "group"
    ? `${r.kind} \`${name}\``
    : `\`${name}\``;
}

function message(subject: Subject, always: boolean, facts: Fact[]): string {
  let head: string;
  let target: string;
  let advice: string;
  switch (subject.kind) {
    case "when": {
      const who = label(subject.resource);
      target = always ? "it would hide" : "it would show";
      head = always
        ? `the \`when\` of ${who} is true for everyone who reaches it, so it hides no one`
        : `${who} is never shown: its \`when\` is false for everyone who reaches it`;
      advice = always
        ? "Leave the `when` out, or check the routing before it."
        : "Remove it, or fix its `when` or the routing before it.";
      break;
    }
    case "skip":
      target = always ? "it would not send on" : "it would send on";
      head = always
        ? `skip \`${subject.name}\` jumps for everyone who reaches it: its \`when\` is always true there`
        : `skip \`${subject.name}\` never jumps: its \`when\` is false for everyone who reaches it`;
      advice = always
        ? "Leave the `when` out, or check the routing before it."
        : "Remove the skip, or fix its `when` or the routing before it.";
      break;
    case "terminate":
      target = always ? "it would let continue" : "it would end";
      head = always
        ? `terminate \`${subject.name}\` ends the survey for everyone who reaches it: its \`when\` is always true there`
        : `terminate \`${subject.name}\` never ends the survey: its \`when\` is false for everyone who reaches it`;
      advice = always
        ? "Leave the `when` out, or check the routing before it."
        : "Remove the terminate, or fix its `when` or the routing before it.";
      break;
    case "validation":
      target = always ? "it would refuse" : "it would accept";
      head = always
        ? `this validation rule of \`${subject.name}\` holds for every answer anyone who reaches it can give`
        : `this validation rule of \`${subject.name}\` refuses every answer anyone who reaches it can give`;
      advice = always
        ? "Remove the rule, or check the routing before it."
        : "Fix the rule or the routing before it.";
      break;
    case "confirmation":
      target = always ? "it would not prompt" : "it would prompt";
      head = always
        ? `this confirmation rule of \`${subject.name}\` prompts on every answer anyone who reaches it can give`
        : `this confirmation rule of \`${subject.name}\` never prompts for any answer anyone who reaches it can give`;
      advice = always
        ? "Check the rule or the routing before it."
        : "Remove the rule, or fix its `when` or the routing before it.";
      break;
  }
  // The routing first, then the answers it relies on.
  const ordered = [
    ...facts.filter((f) => f.source.kind !== "asked"),
    ...facts.filter((f) => f.source.kind === "asked"),
  ];
  const reasons = [...new Set(ordered.map((f) => because(f.source, target)))];
  return `${head}: ${reasons.join(", and ")}. ${advice}`;
}

function because(source: Source, target: string): string {
  switch (source.kind) {
    case "skip":
      return `\`${source.name}\` skips everyone ${target}`;
    case "jump":
      return `everyone here arrives through skip \`${source.name}\`, whose \`when\` held`;
    case "terminate":
      return `\`${source.name}\` ends the survey for everyone ${target}`;
    case "container":
      return `it is inside ${source.of} \`${source.name}\`, whose \`when\` leaves out everyone ${target}`;
    case "asked":
      return source.answered
        ? `\`${source.name}\` is required and asked of everyone before here`
        : `\`${source.name}\` is shown to everyone before here`;
    case "choice":
      return `picking ${JSON.stringify(source.value)} on \`${source.name}\` ends the survey`;
    case "own":
      return `the rule is checked only when the \`when\` of \`${source.name}\` holds`;
  }
}
