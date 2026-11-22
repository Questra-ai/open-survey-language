/**
 * Function-call checks — every call to a registered function has the number
 * of arguments the function takes, a keyword argument is one of its literal
 * keywords, and a literal regular expression stays inside the portable
 * pattern subset.
 *
 * `file()` is checked with the file references, where its argument rules
 * live (see `../file-references.ts`).
 */
import { STANDARD_FUNCTIONS, type Node } from "../expressions/index.ts";
import type { Finding } from "../resources/registry.ts";
import { portablePatternIssue } from "../shared/pattern.ts";
import { FILE_FUNCTION } from "../shared/file-name.ts";

const FUNCTIONS = new Map(STANDARD_FUNCTIONS.map((fn) => [fn.name, fn]));

function count(n: number): string {
  return `${n} argument${n === 1 ? "" : "s"}`;
}

function expectedArity({ min, max }: { min: number; max?: number }): string {
  if (max === undefined) return `at least ${count(min)}`;
  if (min === max) return min === 0 ? "no arguments" : `exactly ${count(min)}`;
  return `${min} to ${max} arguments`;
}

function quoted(words: readonly string[]): string {
  const list = words.map((word) => JSON.stringify(word));
  return list.length < 2
    ? list.join("")
    : `${list.slice(0, -1).join(", ")} or ${list.at(-1)}`;
}

export function checkFunctionCalls(
  node: Node,
  path: string,
  findings: Finding[],
  localNames: ReadonlySet<string> = new Set(),
): void {
  const report = (reason: string) => {
    if (!findings.some((f) => f.path === path && f.reason === reason))
      findings.push({ path, level: "low", reason });
  };
  const scopes: ReadonlySet<string>[] = [localNames];
  const isLocal = (name: string) => scopes.some((names) => names.has(name));
  const within = (names: Array<string | null>, visit: () => void) => {
    scopes.push(new Set(names.filter((name) => name !== null)));
    visit();
    scopes.pop();
  };
  const visit = (n: Node): void => {
    switch (n.t) {
      case "call": {
        const fn =
          n.callee.t === "ident" && !isLocal(n.callee.name)
            ? FUNCTIONS.get(n.callee.name)
            : undefined;
        if (fn && fn.name !== FILE_FUNCTION) {
          const { min, max } = fn.arity;
          if (n.args.length < min || (max !== undefined && n.args.length > max))
            report(
              `${fn.name}() takes ${expectedArity(fn.arity)}; found ${n.args.length}`,
            );
          for (const [position, words] of Object.entries(fn.keywords ?? {})) {
            const argument = n.args[Number(position)];
            if (argument === undefined) continue;
            if (
              argument.t !== "lit" ||
              typeof argument.v !== "string" ||
              !words.includes(argument.v)
            )
              report(
                `argument ${Number(position) + 1} of ${fn.name}() must be the keyword ${quoted(words)}`,
              );
          }
          for (const position of fn.patterns ?? []) {
            const argument = n.args[position];
            if (argument?.t !== "lit" || typeof argument.v !== "string")
              continue;
            const issue = portablePatternIssue(argument.v);
            if (issue) report(`${fn.name}(): ${issue}`);
          }
        }
        visit(n.callee);
        for (const argument of n.args) visit(argument);
        return;
      }
      case "member":
        visit(n.obj);
        if (n.computedKey) visit(n.computedKey);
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
        for (const [, value] of n.entries) visit(value);
        return;
      case "arrow":
        return within(n.params, () => visit(n.body));
      case "listFor":
        visit(n.source);
        return within([n.valueVar, n.keyVar], () => {
          visit(n.body);
          if (n.filter) visit(n.filter);
        });
      case "objectFor":
        visit(n.source);
        return within([n.valueVar, n.keyVar], () => {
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
  visit(node);
}
