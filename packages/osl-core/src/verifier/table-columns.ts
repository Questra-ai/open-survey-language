/**
 * Reads of a `table` that declares `columns`: every column name a lookup
 * writes as a string literal, and every column read from a row (`row.code`),
 * must be a declared column. The check reads the declaration only; it never
 * opens the table's file. A column name computed at runtime is left to the
 * host.
 */
import type { Node } from "../expressions/index.ts";
import type { Finding, Scope } from "../resources/registry.ts";
import { describeColumns } from "../resources/table.ts";

/** Argument positions that name a column, per lookup function. */
const COLUMN_ARGUMENTS: Readonly<Record<string, readonly number[]>> = {
  lookup: [1, 3],
  lookupRow: [1],
  lookupRows: [1],
  column: [1],
};

export function checkTableColumnReferences(
  node: Node,
  path: string,
  scope: Scope,
  findings: Finding[],
): void {
  const visit = (n: Node): void => {
    if (
      n.t === "call" &&
      n.callee.t === "ident" &&
      Object.hasOwn(COLUMN_ARGUMENTS, n.callee.name)
    ) {
      const table = n.args[0];
      const resource =
        table?.t === "ident"
          ? scope.resourceScopes?.resources.get(table.name)
          : undefined;
      if (resource?.kind === "table" && resource.columns !== undefined)
        for (const position of COLUMN_ARGUMENTS[n.callee.name]!) {
          const argument = n.args[position];
          if (
            argument?.t === "lit" &&
            typeof argument.v === "string" &&
            !Object.hasOwn(resource.columns, argument.v)
          )
            findings.push({
              path,
              level: "low",
              reason: `${n.callee.name} reads column "${argument.v}", which table "${resource.name}" does not declare; its columns are ${describeColumns(resource.columns)}`,
            });
        }
    }
    for (const value of Object.values(n)) {
      if (Array.isArray(value))
        for (const item of value) {
          if (Array.isArray(item)) item.forEach(visitAny);
          else visitAny(item);
        }
      else visitAny(value);
    }
  };
  const visitAny = (value: unknown): void => {
    if (value && typeof value === "object" && "t" in value)
      visit(value as Node);
  };
  visit(node);
}

/**
 * What to report of `member` read from a row of one of `tables`, none of
 * which declares it; undefined when the value read is not a row.
 */
export function undeclaredRowColumn(
  member: string,
  tables: readonly string[],
  scope: Scope,
): string | undefined {
  const declared = tables.flatMap((name) => {
    const table = scope.resourceScopes?.resources.get(name);
    return table?.kind === "table" && table.columns !== undefined
      ? [{ name, columns: describeColumns(table.columns) }]
      : [];
  });
  if (declared.length === 0) return undefined;
  if (declared.length === 1)
    return `row reads column "${member}", which table "${declared[0]!.name}" does not declare; its columns are ${declared[0]!.columns}`;
  return `row reads column "${member}", which none of its tables declares: ${declared.map(({ name, columns }) => `table "${name}" has ${columns}`).join("; ")}`;
}
