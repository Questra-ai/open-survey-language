/**
 * An element's name is not its answer. An answer is read through a member,
 * `Q1.value`, and a function never takes an element in place of one:
 * `Q1 == 1`, `contains(Q2, 3)` and `length(Q2)` are errors.
 *
 * A name written on its own means the element only where the language gives
 * the element itself a meaning:
 *
 *   - a `forEach` name is the list of its passes;
 *   - a `table` name is the first argument of a function that reads a table
 *     (`lookup`, `lookupRow`, `lookupRows`, `column`, `rows`);
 *   - the `outcome` of a choice's inline `terminate` written in a list
 *     expression is a reference to an outcome, checked as one (see
 *     `inlineTerminateOutcomes`).
 *
 * The same rule holds for an element read through a loop pass:
 * `pass.rating.value`, never `pass.rating`.
 */
import type { Node } from "../expressions/index.ts";
import type { TypeEnvironment, ValueType } from "../expressions/value-types.ts";
import { inferNodeType } from "../expressions/value-types.ts";
import { getResourceKind, type Resource } from "../resources/index.ts";

/** Functions whose first argument is a `table`, by name. */
export const TABLE_FUNCTIONS: ReadonlySet<string> = new Set([
  "lookup",
  "lookupRow",
  "lookupRows",
  "column",
  "rows",
]);

export type ElementRead = {
  /** The expression as written: `Q1` or `pass.rating`. */
  written: string;
  kind: Resource["kind"];
  resource?: Resource;
};

/** The element a type stands for, when the type is an element read whole. */
export function elementOfType(type: ValueType): Resource["kind"] | undefined {
  return typeof type === "object" && type.type === "object"
    ? (type.element as Resource["kind"] | undefined)
    : undefined;
}

/**
 * Every place in `node` where an element is read whole, outside the
 * positions where that means the element itself.
 */
export function elementReads(
  node: Node,
  options: {
    /** The kind and resource a name written in the expression refers to. */
    lookup(name: string): { kind?: Resource["kind"]; resource?: Resource };
    /** Names bound by the expression's surroundings, never elements. */
    locals?: ReadonlySet<string>;
    /** Types of loop passes and other read-through values, when known. */
    env?: TypeEnvironment;
  },
): ElementRead[] {
  const out: ElementRead[] = [];
  const scopes: ReadonlySet<string>[] = [options.locals ?? new Set()];
  const typed: Array<Map<string, ValueType>> = [];
  const isLocal = (name: string) => scopes.some((names) => names.has(name));
  const env = (): TypeEnvironment | undefined =>
    options.env
      ? {
          ...options.env,
          locals: new Map([
            ...(options.env.locals ?? []),
            ...typed.flatMap((m) => [...m]),
          ]),
        }
      : undefined;
  const within = (
    names: Array<string | null>,
    type: ValueType,
    visit: () => void,
  ) => {
    const bound = names.filter((name): name is string => name !== null);
    scopes.push(new Set(bound));
    typed.push(new Map(bound.map((name) => [name, type])));
    visit();
    scopes.pop();
    typed.pop();
  };
  const sourceItems = (source: Node): ValueType => {
    const e = env();
    if (!e) return "any";
    const type = inferNodeType(source, e);
    if (typeof type === "object" && type.type === "array") return type.items;
    if (typeof type === "object" && type.type === "union") {
      const lists = type.options.filter(
        (option) => typeof option === "object" && option.type === "array",
      );
      if (lists.length === 1 && typeof lists[0] === "object")
        return (lists[0] as { items: ValueType }).items;
    }
    return "any";
  };

  /**
   * `allowed` names a position where an element read whole is meaningful:
   * `table` for a table function's first argument.
   */
  const visit = (n: Node, allowed?: "table"): void => {
    switch (n.t) {
      case "ident": {
        if (isLocal(n.name)) return;
        const { kind, resource } = options.lookup(n.name);
        if (kind === undefined || kind === "forEach" || kind === allowed)
          return;
        out.push({ written: n.name, kind, resource });
        return;
      }
      case "member": {
        // The object of a member access is read through the member.
        visitObject(n.obj);
        if (n.computedKey) visit(n.computedKey);
        if (n.computed || (n.obj.t === "ident" && !isLocal(n.obj.name))) return;
        // A member that is itself an element: a body element of a pass.
        const e = env();
        if (!e) return;
        const kind = elementOfType(inferNodeType(n, e));
        if (kind !== undefined && kind !== "forEach")
          out.push({ written: written(n), kind });
        return;
      }
      case "call":
        if (n.callee.t !== "ident") visitObject(n.callee);
        n.args.forEach((argument, i) =>
          visit(
            argument,
            i === 0 &&
              n.callee.t === "ident" &&
              !isLocal(n.callee.name) &&
              TABLE_FUNCTIONS.has(n.callee.name)
              ? "table"
              : undefined,
          ),
        );
        return;
      case "unary":
        return visit(n.arg);
      case "bin":
        visit(n.left);
        return visit(n.right);
      case "log":
        for (const child of n.children) visit(child);
        return;
      case "cond":
        visit(n.test);
        visit(n.cons);
        return visit(n.alt);
      case "arr":
        for (const item of n.items) visit(item);
        return;
      case "obj":
        for (const [key, value] of n.entries) {
          if (key === "terminate" && value.t === "obj") {
            for (const [field, inner] of value.entries)
              if (field !== "outcome" || inner.t !== "ident") visit(inner);
          } else visit(value);
        }
        return;
      case "arrow":
        return within(n.params, "any", () => visit(n.body));
      case "listFor":
        visit(n.source);
        return within([n.valueVar, n.keyVar], sourceItems(n.source), () => {
          visit(n.body);
          if (n.filter) visit(n.filter);
        });
      case "objectFor":
        visit(n.source);
        return within([n.valueVar, n.keyVar], sourceItems(n.source), () => {
          visit(n.keyExpr);
          visit(n.valueExpr);
          if (n.filter) visit(n.filter);
        });
      case "tpl":
        for (const expression of n.exprs) visit(expression);
        return;
      default:
        return;
    }
  };
  /** The object of a member access: not itself read whole. */
  const visitObject = (n: Node): void => {
    if (n.t === "ident") return;
    if (n.t === "member") {
      visitObject(n.obj);
      if (n.computedKey) visit(n.computedKey);
      return;
    }
    visit(n);
  };
  visit(node);
  return out;
}

function written(n: Node): string {
  if (n.t === "ident") return n.name;
  if (n.t === "member")
    return n.computed
      ? `${written(n.obj)}[${n.prop}]`
      : `${written(n.obj)}.${n.prop}`;
  return "…";
}

/**
 * The outcomes named by the inline terminates of the literal entries in a
 * list expression: `{ value = 9, label = "None", terminate = { outcome = x } }`.
 * Each is a reference to an outcome, not an expression.
 */
export function inlineTerminateOutcomes(node: Node): string[] {
  const out: string[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== "object" || !("t" in value)) return;
    const n = value as Node;
    if (n.t === "obj")
      for (const [key, inner] of n.entries)
        if (key === "terminate" && inner.t === "obj")
          for (const [field, outcome] of inner.entries)
            if (field === "outcome" && outcome.t === "ident")
              out.push(outcome.name);
    Object.values(n).forEach(visit);
  };
  visit(node);
  return out;
}

/** What an element read whole should be written as instead. */
export function elementReadReason(read: ElementRead): string {
  const { written: name, kind, resource } = read;
  const spec = getResourceKind(kind);
  if (spec?.exposes.value)
    return `"${name}" is a ${kind}, not its answer: write \`${name}.value\` to read the answer`;
  if (kind === "table")
    return `table "${name}" is read by the functions that take a table as their first argument (lookup, lookupRow, lookupRows, column, rows), such as \`rows(${name})\``;
  if (kind === "outcome")
    return `outcome "${name}" is not a value; it is named only by \`mark.outcome\`, \`terminate.outcome\`, \`quota.outcome\` and a choice's inline \`terminate\``;
  const members = [
    ...Object.keys(spec?.members ?? spec?.outputs ?? {}),
    ...(resource?.kind === "custom" ? Object.keys(resource.outputs) : []),
  ];
  const listed = members.map((member) => `\`${name}.${member}\``).join(", ");
  return members.length
    ? `${kind} "${name}" has no value: read one of its members (${listed})`
    : `${kind} "${name}" has no value and cannot be read in an expression`;
}
