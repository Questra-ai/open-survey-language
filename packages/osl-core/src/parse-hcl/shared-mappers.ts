import { AnnotationTagsSchema } from "../shared/annotations.ts";
import { readResourceReference } from "../shared/resource-reference.ts";
/**
 * Shared HCL → IR mappers for nested values that show up in multiple
 * resource kinds: DataType, ChoiceSource, Choice, ExternalSource,
 * MatrixAnswer, plus the resource-tag mixin.
 *
 * Pure functions: each takes a raw value (or value plus a `stripInterp`
 * helper) and returns the typed IR shape.
 */
import { CHOICE_SOURCE_KIND_NAMES } from "../shared/choice-source.ts";
import { MATRIX_ANSWER_KIND_NAMES } from "../shared/matrix-answer.ts";
import {
  normalizeEntryTrace,
  type Choice,
  type ChoiceSource,
  type ChoiceOtherSpecify,
  type ChoiceTerminate,
  type Constraint,
  type EntryTraceSpec,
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

export function mapChoiceSource(raw: unknown): ChoiceSource {
  // Allow a bare `choices = [...]` shortcut: inline
  // arrays are the usual form for static lists, so we wrap them into the canonical
  // `{ kind: "static", choices: [...] }` form.
  if (Array.isArray(raw)) {
    return { kind: "static", choices: raw.map(mapChoice) };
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
        ? (node["choices"] as unknown[]).map(mapChoice)
        : [];
      return { kind: "static", choices };
    }
    case "fromAsk":
    case "fromSelections": {
      const filter = unwrapRuntimeExpression(node["filter"], "filter");
      const legacySelection = readLegacyFromAskSelection(node["align"]);
      if (
        kind === "fromAsk" &&
        legacySelection !== undefined &&
        legacySelection !== "selected"
      ) {
        throw new Error(
          `ChoiceSource kind "fromAsk" with align.selection = "${legacySelection}" has no "fromSelections" equivalent; use an expression source instead.`,
        );
      }
      const order = readSelectionSourceOrder(node);
      return {
        kind: "fromSelections",
        sourceName: stripInterp(
          node["sourceName"] ?? node["askName"],
        ) as string,
        ...(order !== undefined ? { order } : {}),
        ...(filter !== undefined ? { filter } : {}),
      };
    }
    case "fromList": {
      const filter = unwrapRuntimeExpression(node["filter"], "filter");
      return {
        kind: "fromList",
        listName: stripInterp(node["listName"]) as string,
        ...(filter !== undefined ? { filter } : {}),
      };
    }
    case "expression":
      return {
        kind: "expression",
        expression: requireRuntimeExpression(node["expression"], "expression"),
      };
    default:
      throw new Error(
        `Unknown ChoiceSource kind: ${kind} (expected ${CHOICE_SOURCE_KIND_NAMES.join("|")})`,
      );
  }
}

function readLegacyFromAskSelection(rawAlign: unknown): string | undefined {
  if (!isObject(rawAlign)) return undefined;
  const raw = rawAlign["selection"];
  return raw === undefined ? undefined : String(stripInterp(raw));
}

function readSelectionSourceOrder(
  node: Record<string, unknown>,
): "sourceOrder" | "random" | "docOrder" | undefined {
  const rawOrder = node["order"];
  if (rawOrder !== undefined) {
    return stripInterp(rawOrder) as "sourceOrder" | "random" | "docOrder";
  }
  const rawAlign = node["align"];
  if (!isObject(rawAlign) || rawAlign["order"] === undefined) return undefined;
  return stripInterp(rawAlign["order"]) as
    "sourceOrder" | "random" | "docOrder";
}

export function mapChoice(raw: unknown): Choice {
  if (!isObject(raw)) throw new Error("Choice must be an object");
  const node = raw;
  if (node.source !== undefined)
    throw new Error(
      "`source` is not a choice attribute; a choice carries no questionnaire source mapping — remove it",
    );
  if (node["attributes"] !== undefined) {
    throw new Error(
      "Per-choice `attributes` is not supported. Move lookup data into a derived `compute` resource whose `choice {}` blocks use `when = contains([...], <Source>.value)` predicates.",
    );
  }
  if (node["dispositions"] !== undefined) {
    throw new Error(
      'Per-choice `dispositions = [...]` is not supported. Use the discrete keys directly on the choice: `lockPosition = true`, `locked = true`, `exclusive = true`, `terminate = "<code>"` (or an object), `otherSpecify = true` (or an object).',
    );
  }
  if (node["anchorTop"] !== undefined) {
    throw new Error(
      "Choice.anchorTop has been renamed to `lockPosition = true`. Place the choice at the top of the `choices` array and set `lockPosition = true`.",
    );
  }
  if (node["anchorBottom"] !== undefined) {
    throw new Error(
      "Choice.anchorBottom has been renamed to `lockPosition = true`. Place the choice at the bottom of the `choices` array and set `lockPosition = true`.",
    );
  }
  if (node["randomizeExempt"] !== undefined) {
    throw new Error(
      "Choice.randomizeExempt has been renamed to `lockPosition = true`.",
    );
  }
  const choice: Choice = {
    value: stripInterp(node["value"]) as string | number | boolean,
    label: readContent(node["label"]) ?? "",
    ...(node["showIf"] !== undefined
      ? { showIf: requireRuntimeExpression(node["showIf"], "showIf") }
      : {}),
  };
  if (node["selectedIf"] !== undefined) {
    throw new Error(
      "`selectedIf` is not valid HCL. Use `showIf` on presented choice options, or `when` on `compute` `choice {}` blocks.",
    );
  }
  if (node["when"] !== undefined) {
    throw new Error(
      "`when` on a choice object is only valid inside `compute` `choice {}` blocks. Use `showIf` to gate visibility on presented inputs.",
    );
  }
  if (readBooleanFlag(node["lockPosition"], "lockPosition"))
    choice.lockPosition = true;
  if (readBooleanFlag(node["locked"], "locked")) choice.locked = true;
  if (readBooleanFlag(node["exclusive"], "exclusive")) choice.exclusive = true;
  const group = mapChoiceGroup(node["group"]);
  if (group !== undefined) choice.group = group;
  const groupLabel = readContent(node["groupLabel"]);
  if (groupLabel !== undefined) choice.groupLabel = groupLabel;
  const terminate = mapChoiceTerminate(node["terminate"]);
  if (terminate !== undefined) choice.terminate = terminate;
  const otherSpecify = mapChoiceOtherSpecify(node["otherSpecify"]);
  if (otherSpecify !== undefined) choice.otherSpecify = otherSpecify;
  return choice;
}

/** `group = "paramountNets"` — randomization partition tag (Identifier). */
function mapChoiceGroup(raw: unknown): string | undefined {
  if (raw === undefined) return undefined;
  const stripped = stripInterp(raw);
  if (typeof stripped !== "string" || stripped.length === 0) {
    throw new Error(
      `Choice.group must be a non-empty identifier string. Got: ${JSON.stringify(raw)}`,
    );
  }
  return stripped;
}

/** Map a `compute` `choice {}` block (bucket predicate is `when` in HCL and IR). */
export function mapComputeChoice(raw: unknown): Choice {
  if (!isObject(raw)) throw new Error("Choice must be an object");
  if (raw["selectedIf"] !== undefined) {
    throw new Error(
      "`selectedIf` is not valid HCL. Use `when` on `compute` `choice {}` blocks for bucket predicates.",
    );
  }
  const when = raw["when"];
  if (when === undefined) {
    throw new Error(
      "Compute `choice {}` block must declare `when` for the bucket predicate.",
    );
  }
  const { when: _when, selectedIf: _selectedIf, ...rest } = raw;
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

/**
 * `terminate` accepts:
 *   - a bare identifier string `"TermS1"` → `{ code: "TermS1" }`
 *   - `true` → `{}` (terminate with no reason code)
 *   - an object `{ code, message }` (both optional)
 */
function mapChoiceTerminate(raw: unknown): ChoiceTerminate | undefined {
  if (raw === undefined) return undefined;
  const stripped = stripInterp(raw);
  if (stripped === false) return undefined;
  if (stripped === true) return {};
  if (typeof stripped === "string") {
    return { code: stripped };
  }
  if (isObject(raw)) {
    const node = raw;
    const code = stripInterp(node["code"]) as string | undefined;
    const message = readContent(node["message"]);
    const out: ChoiceTerminate = {};
    if (code !== undefined) out.code = code;
    if (message !== undefined) out.message = message;
    return out;
  }
  throw new Error(
    `Choice.terminate must be \`true\`, an identifier string, or an object \`{ code?, message? }\`. Got: ${JSON.stringify(raw)}`,
  );
}

/**
 * `otherSpecify` accepts:
 *   - `true` → `{}` (no sub-prompt)
 *   - an object `{ prompt?, required?, entryTrace? }`
 */
function mapChoiceOtherSpecify(raw: unknown): ChoiceOtherSpecify | undefined {
  if (raw === undefined) return undefined;
  const stripped = stripInterp(raw);
  if (stripped === false) return undefined;
  if (stripped === true) return {};
  if (isObject(raw)) {
    const node = raw;
    const prompt = readContent(node["prompt"]);
    const entryTrace = mapEntryTrace(node["entryTrace"]);
    const required = stripInterp(node["required"]);
    if (required !== undefined && typeof required !== "boolean")
      throw new Error("Choice.otherSpecify.required must be a boolean");
    return {
      ...(prompt !== undefined ? { prompt } : {}),
      ...(required !== undefined ? { required } : {}),
      ...(entryTrace !== undefined ? { entryTrace } : {}),
    };
  }
  throw new Error(
    `Choice.otherSpecify must be \`true\` or an object \`{ prompt?, required?, entryTrace? }\`. Got: ${JSON.stringify(raw)}`,
  );
}

/** `entryTrace` accepts `true` (0.5s default) or `{ intervalSeconds = N }`. */
function mapEntryTrace(raw: unknown): EntryTraceSpec | undefined {
  if (raw === undefined) return undefined;
  const stripped = stripInterp(raw);
  if (stripped === true) return normalizeEntryTrace(true);
  if (isObject(raw)) {
    const intervalSeconds = toNumber(raw["intervalSeconds"]);
    if (
      intervalSeconds === undefined ||
      !(intervalSeconds > 0) ||
      !Number.isFinite(intervalSeconds)
    ) {
      throw new Error("entryTrace.intervalSeconds must be a positive number");
    }
    return { intervalSeconds };
  }
  throw new Error(
    `entryTrace must be \`true\` or \`{ intervalSeconds = N }\`. Got: ${JSON.stringify(raw)}`,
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
  if (body.tags !== undefined) out.tags = AnnotationTagsSchema.parse(body.tags);
  for (const key of ["section", "slot", "label"])
    if (body[key] !== undefined)
      throw new Error(
        `Resource placement ${key} is not supported; declare a page and use page = Name.id`,
      );
  if (body.page !== undefined)
    out.page = readResourceReference(body.page, "page");
  const when = unwrapRuntimeExpression(body.when, "when");
  if (when !== undefined) out.when = when;
  if (body.minDwellSeconds !== undefined)
    throw new Error(
      "minDwellSeconds is not supported; use page telemetry elapsedSeconds in an existing expression where appropriate",
    );
  return out;
}

export function asInputSpec(raw: unknown): InputSpec | undefined {
  if (raw === undefined) return undefined;
  if (!isObject(raw)) return undefined;
  const out: Record<string, unknown> = {};
  if (raw.widget !== undefined)
    throw new Error(
      'input.widget is not supported; use resource tags = ["radio"] (or another frontend annotation); unknown tags are allowed',
    );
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
