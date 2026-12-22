import { getResourceKind, type Resource } from "../resources/index.ts";
import { memberAvailableOn } from "../resources/definition.ts";
import {
  resolveScopedName,
  type ResourceScope,
  type ResourceScopeIndex,
} from "../resources/scopes.ts";
import { tableRowType, type TableResource } from "../resources/table.ts";
import { STANDARD_FUNCTIONS } from "./functions.ts";
import { SESSION_ROOT, SESSION_VALUE_TYPE } from "./globals.ts";
import {
  arrayType,
  unionType,
  memberType,
  inferExpressionType,
  type TypeEnvironment,
  type ValueType,
} from "./value-types.ts";

/**
 * How a type environment reads tables. With `tableRows`, a table that
 * declares its `columns` has typed rows: `rows`, `lookupRow` and
 * `lookupRows` give rows whose cells have their column's type. A row may
 * leave a cell empty, but whether one does is the file's to say, so a cell
 * is not typed as possibly null: `if row.available` over a boolean column
 * is not reported as reading a value that may be null. The verifier's type
 * checks read tables so; every other reader, such as a transpiler choosing
 * how to store a value, sees those rows as unknown.
 *
 * With `wholeNumbers`, `round(n)` without `places` is a whole number, as the
 * function gives, and so is a sum, difference or product of whole numbers
 * (`seats.value * 12`, `round(price.value) * 12`). The verifier reads them
 * so, so that a computed `default` of a question that takes whole numbers can
 * be written; every other reader sees a number, as before.
 */
export type TypeEnvironmentOptions = {
  tableRows?: boolean;
  wholeNumbers?: boolean;
};

/** A row of `table` whose cells have their column's type, without null. */
function declaredRow(table: TableResource): ValueType {
  const row = tableRowType(table);
  if (typeof row !== "object" || row.type !== "object") return row;
  return {
    ...row,
    rowOf: table.name,
    fields: Object.fromEntries(
      Object.entries(row.fields).map(([column, cell]) => [
        column,
        typeof cell === "object" && cell.type === "union"
          ? unionType(...cell.options.filter((option) => option !== "null"))
          : cell,
      ]),
    ),
  };
}

/** The functions that read whole rows of a table, and what each gives for a row of type `row`. */
const ROW_READERS: Readonly<Record<string, (row: ValueType) => ValueType>> = {
  rows: (row) => arrayType(row),
  lookupRows: (row) => arrayType(row),
  lookupRow: (row) => unionType(row, "null"),
};

/**
 * The output types already worked out for one program. An output read by
 * several others is typed once; without this, each path to it would type it
 * again, and a survey whose values build on one another has very many paths.
 */
type OutputTypes = {
  /** By the options that change a type, then by element and output. */
  known: Map<string, Map<Resource, Map<string, ValueType>>>;
  /** The outputs met again while being typed, whose cycle is still open. */
  reentered: Set<string>;
};
const outputTypes = new WeakMap<ResourceScopeIndex, OutputTypes>();

function outputTypesOf(index: ResourceScopeIndex): OutputTypes {
  let types = outputTypes.get(index);
  if (!types)
    outputTypes.set(
      index,
      (types = { known: new Map(), reentered: new Set() }),
    );
  return types;
}

export function resourceTypeEnvironment(
  index: ResourceScopeIndex,
  scope: ResourceScope,
  active = new Set<string>(),
  options: TypeEnvironmentOptions = {},
): TypeEnvironment {
  const types = outputTypesOf(index);
  const mode = `${options.tableRows === true}/${options.wholeNumbers === true}`;
  /**
   * An output's type. One in a cycle depends on where the cycle was entered,
   * so only an output outside every cycle is kept.
   */
  const output = (resource: Resource, member: string): ValueType => {
    const key = `${resource.name}.${member}`;
    if (active.has(key)) {
      types.reentered.add(key);
      return "any";
    }
    const known = types.known.get(mode)?.get(resource)?.get(member);
    if (known !== undefined) return known;
    const outer = types.reentered;
    const reentered = (types.reentered = new Set<string>());
    try {
      const type = readOutput(resource, member, key);
      if (reentered.size === 0) {
        const byResource = types.known.get(mode) ?? new Map();
        types.known.set(mode, byResource);
        const byMember = byResource.get(resource) ?? new Map();
        byResource.set(resource, byMember);
        byMember.set(member, type);
      }
      return type;
    } finally {
      reentered.delete(key);
      for (const open of reentered) outer.add(open);
      types.reentered = outer;
    }
  };
  const readOutput = (
    resource: Resource,
    member: string,
    key: string,
  ): ValueType => {
    const next = new Set(active).add(key);
    const ownScope =
      index.byPath.get(index.resourcePaths.get(resource) ?? "") ?? scope;
    const ownEnv = resourceTypeEnvironment(index, ownScope, next, options);
    const spec = getResourceKind(resource.kind);
    if (
      !spec?.members &&
      ((member === "answered" && spec?.exposes.answered) ||
        (member === "presented" && spec?.exposes.presented))
    )
      return "boolean";
    return (
      spec?.outputType?.(resource, member, {
        resource: (name) => index.resources.get(name),
        expression: (source) => inferExpressionType(source, ownEnv),
      }) ?? "any"
    );
  };
  /**
   * An element as one field of a loop pass: every member it has, typed. A
   * nested loop is its own list of passes.
   */
  const element = (resource: Resource): ValueType | undefined => {
    if (resource.kind === "forEach") return arrayType(pass(resource));
    const spec = getResourceKind(resource.kind);
    if (!spec?.members) return undefined;
    const names = [
      ...Object.keys(spec.members).filter(
        (member) => memberAvailableOn(spec, resource, member) === true,
      ),
      ...(resource.kind === "custom"
        ? Object.keys(resource.outputs ?? {})
        : []),
    ];
    if (resource.kind === "quota")
      names.push(...resource.cells.map((cell) => cell.name));
    // A table that declares its columns has typed rows, read through `rows`,
    // `lookupRow` and `lookupRows`.
    const row =
      options.tableRows &&
      resource.kind === "table" &&
      resource.columns !== undefined
        ? declaredRow(resource)
        : undefined;
    if (!names.length && row === undefined) return undefined;
    return {
      type: "object",
      fields: Object.fromEntries(
        names.map((member) => [member, output(resource, member)]),
      ),
      element: resource.kind,
      ...(row !== undefined ? { row } : {}),
    };
  };
  /** One pass of a loop: its item, its index and its body's elements. */
  const pass = (loop: Extract<Resource, { kind: "forEach" }>): ValueType => {
    const fields: Record<string, ValueType> = {
      item: output(loop, "item"),
      index: "integer",
    };
    const add = (body: Resource[]): void => {
      for (const child of body) {
        const type = "name" in child ? element(child) : undefined;
        if (type !== undefined) fields[child.name] = type;
        if (child.kind === "page" || child.kind === "group") add(child.body);
      }
    };
    add(loop.body);
    return { type: "object", fields };
  };
  const env: TypeEnvironment = {
    ...(options.wholeNumbers ? { wholeArithmetic: true } : {}),
    resolve(name, member) {
      if (name === SESSION_ROOT)
        return member === undefined
          ? SESSION_VALUE_TYPE
          : memberType(SESSION_VALUE_TYPE, member);
      const resolved = resolveScopedName(scope, name);
      const resource = resolved ? index.resources.get(resolved) : undefined;
      if (!resource) return "any";
      // A name read whole is the element, not its answer: a loop is its list
      // of passes, and any other element is its members.
      if (member === undefined) return element(resource) ?? "any";
      return output(resource, member);
    },
    call(name, args) {
      if (options.wholeNumbers && name === "round" && args.length === 1)
        return "integer";
      const table = args[0];
      const reader = ROW_READERS[name];
      if (
        reader &&
        typeof table === "object" &&
        table.type === "object" &&
        table.element === "table" &&
        table.row !== undefined
      )
        return reader(table.row);
      const fn = STANDARD_FUNCTIONS.find((fn) => fn.name === name);
      return typeof fn?.resultType === "function"
        ? fn.resultType(args)
        : (fn?.resultType ?? "any");
    },
  };
  return env;
}
