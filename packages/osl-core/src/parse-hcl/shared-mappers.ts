import { readResourceReference } from "../shared/resource-reference.ts";
/**
 * Shared HCL → IR mappers for nested values that show up in multiple
 * resource kinds: choice lists, Choice, ExternalSource,
 * MatrixAnswer, plus the resource-tag mixin.
 *
 * Pure functions: each takes a raw value (or value plus a `stripInterp`
 * helper) and returns the typed IR shape.
 */
import { MATRIX_ANSWER_KIND_NAMES } from "../shared/matrix-answer.ts";
import {
  type Choice,
  type ChoiceEntry,
  type ChoiceEntriesSource,
  type ChoiceGroup,
  type ChoiceSource,
  type ChoiceOtherSpecify,
  type ChoiceTerminate,
  type Constraint,
  type Expression,
  type ExternalSource,
  type InputSpec,
  type MatrixAnswer,
} from "../shared/index.ts";

import { isObject, toNumber as toNumberRaw } from "./helpers.ts";
import {
  readContent,
  requireRuntimeExpression,
  stripInterp,
  unwrapRuntimeExpression,
} from "./interp.ts";

const toNumber = (v: unknown) => toNumberRaw(v, stripInterp);

export function mapValue(raw: unknown): unknown {
  if (Array.isArray(raw)) return raw.map(mapValue);
  if (isObject(raw)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw)) {
      out[k] = mapValue(v);
    }
    return out;
  }
  return stripInterp(raw);
}

/**
 * The flat choice source of `var` and `param`: a literal list, a
 * `{ kind = "static" | "expression", ... }` object, or an expression.
 */
export function mapChoiceSource(raw: unknown): ChoiceSource {
  if (Array.isArray(raw)) {
    return { kind: "static", choices: raw.map((choice) => mapChoice(choice)) };
  }
  if (!isObject(raw)) {
    const preview =
      typeof raw === "string"
        ? JSON.stringify(raw)
        : typeof raw === "number" || typeof raw === "boolean"
          ? String(raw)
          : raw === null || raw === undefined
            ? String(raw)
            : (JSON.stringify(raw)?.slice(0, 80) ?? typeof raw);
    throw new Error(
      `ChoiceSource must be an object or array (got ${typeof raw}: ${preview})`,
    );
  }
  const node = raw;
  const kind = stripInterp(node["kind"]) as string;
  switch (kind) {
    case "static": {
      const choices = Array.isArray(node["choices"])
        ? (node["choices"] as unknown[]).map((choice) => mapChoice(choice))
        : [];
      return { kind: "static", choices };
    }
    case "expression":
      return {
        kind: "expression",
        expression: requireRuntimeExpression(node["expression"], "expression"),
      };
    default:
      throw new Error(
        `Unknown ChoiceSource kind: ${kind} (expected static|expression)`,
      );
  }
}

/** What a choice list of one element accepts beyond the shared shape. */
export type ChoiceEntriesOptions = {
  /** The element, for messages: `radio "Q1"`. */
  owner: string;
  /** The attribute holding the list; `choices` unless given. */
  attribute?: string;
  /** Choice attributes this element does not accept. */
  omit?: readonly string[];
};

/**
 * `choices` (and a grid's rows and columns) is a literal list of choices and
 * groups, or an expression. Nothing else is accepted.
 */
export function mapChoiceEntries(
  raw: unknown,
  options: ChoiceEntriesOptions,
): ChoiceEntriesSource {
  if (Array.isArray(raw))
    return {
      kind: "static",
      choices: raw.map((entry) => mapChoiceEntry(entry, options)),
    };
  if (typeof raw === "string" && /^\$\{[\s\S]+\}$/.test(raw))
    return {
      kind: "expression",
      expression: requireRuntimeExpression(raw, options.attribute ?? "choices"),
    };
  throw new Error(
    `${options.owner} ${options.attribute ?? "choices"} must be a list of choices or an expression (for example \`[{ value = 1, label = "Yes" }]\` or \`brands.choices\`)`,
  );
}

const CHOICE_ATTRIBUTES = new Set([
  "value",
  "label",
  "locked",
  "exclusive",
  "terminate",
  "otherSpecify",
  "when",
]);

const CHOICE_GROUP_ATTRIBUTES = new Set([
  "key",
  "label",
  "order",
  "locked",
  "choices",
]);

/** An entry with a `value` is a choice; an entry without one is a group. */
function mapChoiceEntry(
  raw: unknown,
  options: ChoiceEntriesOptions,
): ChoiceEntry {
  if (!isObject(raw))
    throw new Error(
      `${options.owner} ${options.attribute ?? "choices"} entries must be choices \`{ value, label }\` or groups \`{ key, label, choices }\``,
    );
  if (raw["value"] !== undefined || raw["key"] === undefined)
    return mapChoice(raw, options);
  for (const key of Object.keys(raw))
    if (!CHOICE_GROUP_ATTRIBUTES.has(key))
      throw new Error(`Unknown attribute "${key}" on a choice group.`);
  const key = stripInterp(raw["key"]);
  if (typeof key !== "string" || !/^[A-Za-z][A-Za-z0-9_]*$/.test(key))
    throw new Error(
      `A choice group's key must be an identifier string. Got: ${JSON.stringify(raw["key"])}`,
    );
  const label = readContent(raw["label"]);
  if (label === undefined)
    throw new Error(`Choice group "${key}" requires a label.`);
  if (!Array.isArray(raw["choices"]) || raw["choices"].length === 0)
    throw new Error(
      `Choice group "${key}" requires a nonempty \`choices\` list.`,
    );
  const order = stripInterp(raw["order"]);
  const group: ChoiceGroup = {
    key,
    label,
    ...(order !== undefined ? { order: order as ChoiceGroup["order"] } : {}),
    choices: (raw["choices"] as unknown[]).map((choice) => {
      if (isObject(choice) && choice["value"] === undefined && "key" in choice)
        throw new Error(
          `Choice group "${key}" cannot contain another group; a group holds choices.`,
        );
      return mapChoice(choice, options);
    }),
  };
  if (readBooleanFlag(raw["locked"], "locked")) group.locked = true;
  return group;
}

export function mapChoice(
  raw: unknown,
  options?: ChoiceEntriesOptions,
): Choice {
  if (!isObject(raw)) throw new Error("Choice must be an object");
  const node = raw;
  for (const key of Object.keys(node)) {
    if (!CHOICE_ATTRIBUTES.has(key))
      throw new Error(`Unknown attribute "${key}" on a choice.`);
    if (options?.omit?.includes(key))
      throw new Error(
        `Unknown attribute "${key}" on a choice of ${options.owner}.`,
      );
  }
  const choice: Choice = {
    value: stripInterp(node["value"]) as string | number | boolean,
    label: readContent(node["label"]) ?? "",
    ...(node["when"] !== undefined
      ? { when: requireRuntimeExpression(node["when"], "when") }
      : {}),
  };
  if (readBooleanFlag(node["locked"], "locked")) choice.locked = true;
  if (readBooleanFlag(node["exclusive"], "exclusive")) choice.exclusive = true;
  const terminate = mapChoiceTerminate(node["terminate"]);
  if (terminate !== undefined) choice.terminate = terminate;
  const otherSpecify = mapChoiceOtherSpecify(node["otherSpecify"]);
  if (otherSpecify !== undefined) choice.otherSpecify = otherSpecify;
  return choice;
}

/** Map a `var` `choice {}` block (bucket predicate is `when` in HCL and IR). */
export function mapVarChoice(raw: unknown): Choice {
  if (!isObject(raw)) throw new Error("Choice must be an object");
  const when = raw["when"];
  if (when === undefined) {
    throw new Error(
      "A `var` `choice {}` block must declare `when` for the bucket predicate.",
    );
  }
  const { when: _when, ...rest } = raw;
  const choice = mapChoice(rest);
  return {
    ...choice,
    when: requireRuntimeExpression(when, "when"),
  };
}

/**
 * Read a flag-only choice key. Accepted forms:
 *   - omitted / `undefined` → flag is off
 *   - `true` (literal or `${true}`) → flag is on
 *   - `false` (literal or `${false}`) → flag is off
 * Anything else throws so authors don't silently get the wrong shape.
 */
function readBooleanFlag(raw: unknown, attr: string): boolean {
  if (raw === undefined) return false;
  const v = stripInterp(raw);
  if (v === true) return true;
  if (v === false) return false;
  throw new Error(
    `Choice.${attr} must be \`true\` (or omitted). Got: ${JSON.stringify(raw)}`,
  );
}

/** `terminate = { outcome = nonBuyer }`, a reference to an `outcome` element. */
function mapChoiceTerminate(raw: unknown): ChoiceTerminate | undefined {
  if (raw === undefined) return undefined;
  if (!isObject(raw))
    throw new Error(
      `A choice's terminate must be \`{ outcome = <outcome name> }\`. Got: ${JSON.stringify(raw)}`,
    );
  for (const key of Object.keys(raw))
    if (key !== "outcome")
      throw new Error(`Unknown attribute "${key}" on a choice's terminate.`);
  const outcome =
    typeof raw["outcome"] === "string"
      ? /^\$\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}$/.exec(raw["outcome"])?.[1]
      : undefined;
  if (outcome === undefined)
    throw new Error(
      `A choice's terminate.outcome must name an outcome element without quotes (for example \`{ outcome = nonBuyer }\`). Got: ${JSON.stringify(raw["outcome"])}`,
    );
  return { outcome };
}

/**
 * `otherSpecify` accepts:
 *   - `true` → `{}` (no sub-prompt)
 *   - an object `{ prompt?, required? }`
 */
function mapChoiceOtherSpecify(raw: unknown): ChoiceOtherSpecify | undefined {
  if (raw === undefined) return undefined;
  const stripped = stripInterp(raw);
  if (stripped === false) return undefined;
  if (stripped === true) return {};
  if (isObject(raw)) {
    const node = raw;
    for (const key of Object.keys(node))
      if (key !== "prompt" && key !== "required")
        throw new Error(
          `Unknown attribute "${key}" on a choice's otherSpecify.`,
        );
    const prompt = readContent(node["prompt"]);
    const required = stripInterp(node["required"]);
    if (required !== undefined && typeof required !== "boolean")
      throw new Error("Choice.otherSpecify.required must be a boolean");
    return {
      ...(prompt !== undefined ? { prompt } : {}),
      ...(required !== undefined ? { required } : {}),
    };
  }
  throw new Error(
    `Choice.otherSpecify must be \`true\` or an object \`{ prompt?, required? }\`. Got: ${JSON.stringify(raw)}`,
  );
}

export function mapExternalSource(raw: unknown): ExternalSource {
  if (!isObject(raw)) throw new Error("ExternalSource must be an object");
  const node = raw;
  const kind = stripInterp(node["kind"]) as string;
  switch (kind) {
    case "queryString":
    case "participantSource":
      return { kind, key: stripInterp(node["key"]) as string };
    case "constant":
      return {
        kind: "constant",
        value: mapValue(node["value"]) as
          | string
          | number
          | boolean
          | null
          | unknown[]
          | Record<string, unknown>,
      };
    default:
      throw new Error(`Unknown ExternalSource kind: ${kind}`);
  }
}

export function mapMatrixAnswer(raw: unknown): MatrixAnswer {
  if (!isObject(raw)) {
    throw new Error("matrix.answer must be an object with a `kind` field");
  }
  const node = raw;
  const kind = stripInterp(node["kind"]) as string;
  switch (kind) {
    case "pickOne":
      return { kind: "pickOne" };
    case "pickMany": {
      const out: MatrixAnswer = { kind: "pickMany" };
      const min = toNumber(node["min"]);
      const max = toNumber(node["max"]);
      if (min !== undefined) out.min = min;
      if (max !== undefined) out.max = max;
      return out;
    }
    case "rate":
      return {
        kind: "rate",
        scalar: stripInterp(node["scalar"]) as "integer" | "number" | "boolean",
      };
    case "allocate": {
      const out: MatrixAnswer = {
        kind: "allocate",
        scalar: stripInterp(node["scalar"]) as "integer" | "number",
      };
      const rowSum = mapSum(node["rowSum"]);
      const colSum = mapSum(node["colSum"]);
      if (rowSum) (out as { rowSum?: typeof rowSum }).rowSum = rowSum;
      if (colSum) (out as { colSum?: typeof colSum }).colSum = colSum;
      const valueRange = mapValueRange(node["valueRange"]);
      if (valueRange)
        (out as { valueRange?: typeof valueRange }).valueRange = valueRange;
      const prefix = stripInterp(node["prefix"]);
      if (typeof prefix === "string" && prefix.length > 0) {
        (out as { prefix?: string }).prefix = prefix;
      }
      const suffix = stripInterp(node["suffix"]);
      if (typeof suffix === "string" && suffix.length > 0) {
        (out as { suffix?: string }).suffix = suffix;
      }
      return out;
    }
    default:
      throw new Error(
        `Unknown matrix.answer kind: ${kind} (expected ${MATRIX_ANSWER_KIND_NAMES.join("|")})`,
      );
  }
}

function mapSum(
  raw: unknown,
): { target?: number | string; tolerance?: number } | undefined {
  if (!isObject(raw)) return undefined;
  const node = raw;
  const out: { target?: number | string; tolerance?: number } = {};
  if (node["target"] !== undefined) {
    const target = node["target"];
    out.target =
      typeof target === "number" ? target : (stripInterp(target) as string);
  }
  const tolerance = toNumber(node["tolerance"]);
  if (tolerance !== undefined) out.tolerance = tolerance;
  return out;
}

function mapValueRange(
  raw: unknown,
): { min?: number; max?: number } | undefined {
  if (!isObject(raw)) return undefined;
  const node = raw;
  const min = toNumber(node["min"]);
  const max = toNumber(node["max"]);
  if (min === undefined && max === undefined) return undefined;
  return {
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
  };
}

export function readResourceTags(
  body: Record<string, unknown>,
): import("../shared/resource-tags.ts").ResourceTags {
  const out: ReturnType<typeof readResourceTags> = {};
  if (body.page !== undefined)
    out.page = readResourceReference(body.page, "page");
  const when = unwrapRuntimeExpression(body.when, "when");
  if (when !== undefined) out.when = when;
  return out;
}

export function asInputSpec(raw: unknown): InputSpec | undefined {
  if (raw === undefined) return undefined;
  if (!isObject(raw)) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k === "orderFrom") {
      const expr = unwrapRuntimeExpression(v, "orderFrom");
      if (expr !== undefined) out[k] = expr;
    } else {
      out[k] = mapValue(v);
    }
  }
  return out as unknown as InputSpec;
}

export function asValidation(raw: unknown): Constraint[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return (raw as unknown[]).flatMap((entry) => {
    if (!isObject(entry)) return [];
    const kind = stripInterp(entry["kind"]) as string;
    switch (kind) {
      case "min":
      case "max": {
        const value = entry["value"];
        const out: Constraint = {
          kind,
          value:
            typeof value === "number"
              ? value
              : requireRuntimeExpression(value, `${kind}.value`),
        };
        return [out];
      }
      case "length": {
        const min = toNumber(entry["min"]);
        const max = toNumber(entry["max"]);
        const out: Constraint = { kind: "length" };
        if (min !== undefined) (out as { min?: number }).min = min;
        if (max !== undefined) (out as { max?: number }).max = max;
        return [out];
      }
      case "regex": {
        const out: Constraint = {
          kind: "regex",
          pattern: stripInterp(entry["pattern"]) as string,
        };
        const message = readContent(entry["message"]);
        if (message !== undefined) {
          (out as { message?: string }).message = message;
        }
        return [out];
      }
      case "expression": {
        const out: Constraint = {
          kind: "expression",
          expression: requireRuntimeExpression(
            entry["expression"],
            "expression",
          ),
        };
        const message = readContent(entry["message"]);
        if (message !== undefined) {
          (out as { message?: string }).message = message;
        }
        return [out];
      }
      default:
        return [];
    }
  });
}
