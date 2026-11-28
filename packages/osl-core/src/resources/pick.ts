/**
 * `pick` — gives a respondent some items from a list. Its output is always a
 * list.
 *
 *   pick "productPool" {
 *     from      = products.choices
 *     count     = 2
 *     balanceOn = [ageBracket.value, gender.value, contains(brands.value, 3)]
 *   }
 *
 *   pick "claimSet" {
 *     from = claimDesign.versions
 *   }
 *
 *   forEach "claimTask" {
 *     over = claimSet.value[0].tasks
 *     maxdiff "priorities" { … set = claimTask.item … }
 *   }
 *
 * `from` is any list: a choice list's choices, any list expression a
 * question's `choices` accepts, or a design table's `versions`. `count`
 * (default 1) is how many items are picked. `method` is `"leastFill"` (the
 * default) or `"random"`. Least fill gives the `count` items with the lowest
 * counts, ties broken at random, and an item's count rises the moment a
 * respondent is given it: respondents who later drop out stay counted, and a
 * screen-out releases the item. `balanceOn` keeps one tally per combination
 * of its values, so a respondent gets the lowest-count items among
 * respondents with the same values; each entry is a category read from
 * something asked or worked out before the pick. A random draw keeps no
 * counts. A respondent for whom `when` is false gets an empty list.
 */
import {
  PickTargetsSchema,
  readPickTargets,
  verifyTargetDomain,
} from "./pick-targets.ts";
import { z } from "zod";
import { ANNOTATION_FIELDS } from "../shared/annotations.ts";
import { expressionField } from "../shared/expression.ts";
import { IdentifierSchema } from "../shared/identifier.ts";
import {
  arrayType,
  elementType,
  valueTypeAssignable,
  type ValueType,
} from "../expressions/value-types.ts";
import { parseExpression } from "../expressions/parse.ts";
import { referencedRootIdentifiers } from "../expressions/dependencies.ts";
import { defineResource } from "./definition.ts";
import type { VerifyContext } from "./registry.ts";

/** How a pick chooses: by least fill (the default) or by a random draw. */
export const PickMethodSchema = z.enum(["leastFill", "random"]);
export type PickMethod = z.infer<typeof PickMethodSchema>;

/** @public */
export const PickResourceSchema = z.object({
  kind: z.literal("pick"),
  name: IdentifierSchema,
  /** The list to pick from. */
  from: expressionField({ type: "array", items: "any" }),
  /** How many items to pick; 1 when left out. */
  count: z.number().int().min(1).optional(),
  /** `"leastFill"` when left out. */
  method: PickMethodSchema.optional(),
  /** Least fill keeps one tally per combination of these categories. */
  balanceOn: z.array(expressionField("any")).min(1).optional(),
  targets: PickTargetsSchema.optional(),
  /** Gives a pick only to respondents for whom this holds; others get `[]`. */
  when: expressionField("boolean").optional(),
  ...ANNOTATION_FIELDS,
});

/** @public */
export type PickResource = z.infer<typeof PickResourceSchema>;

/**
 * Elements whose position does not matter: they are declared or supplied
 * before the survey starts, not asked or worked out where they are written.
 */
const POSITIONLESS: ReadonlySet<string> = new Set([
  "param",
  "choiceList",
  "table",
  "outcome",
  "metadata",
]);

export const pickKind = defineResource<PickResource>({
  kind: "pick",
  schema: PickResourceSchema,
  description:
    'Gives the respondent `count` items (default 1) from the list `from`: a choice list\'s choices, any list expression, or a design table\'s `versions`. `method` is `"leastFill"`, the default, which gives the items with the lowest counts by least fill (ties broken at random, an item counted the moment it is given, so respondents who later drop out stay counted and a screen-out releases the item), or `"random"`, a plain draw. Optional named target blocks rank eligible groups by assignments divided by target N. Least fill may balance on `balanceOn`, a list of categories asked before the pick. Optional `when` limits who gets a pick. Its `value` is always a list.',
  authoring: "named",
  hclAttributes: { omit: ["targets"] },
  members: {
    value: {
      schema: z.array(z.unknown()),
      description:
        "The items picked for this respondent, as a list even when `count` is 1: each item as `from` holds it. Picked from choices, an item is a choice record, as a `selected` item is (`productPool.value[0].label`); picked from a design's `versions`, it is a version record, `{ version, tasks }`. `[]` when `when` is false.",
      example: "productPool.value[0].label",
      type: (resource, ctx) =>
        arrayType(elementType(ctx.expression(resource.from))),
    },
  },
  toHcl(resource, ctx) {
    const parts: string[] = [ctx.expression("from", resource.from)];
    if (resource.count !== undefined)
      parts.push(ctx.attribute("count", resource.count));
    if (resource.method !== undefined)
      parts.push(ctx.attribute("method", resource.method));
    if (resource.balanceOn !== undefined)
      parts.push(
        ctx.expression("balanceOn", `[${resource.balanceOn.join(", ")}]`),
      );
    if (resource.when !== undefined)
      parts.push(ctx.expression("when", resource.when));
    if (resource.annotations !== undefined)
      parts.push(ctx.attribute("annotations", resource.annotations));
    return ctx.block([
      parts.join("\n"),
      ...(resource.targets ?? []).map(({ name, values, n }) =>
        ctx.literalBlock("target", name, { values, n }),
      ),
    ]);
  },
  fromHcl(label, body, ctx) {
    const name = label!;
    if (body.from === undefined)
      throw new Error(
        `pick "${name}" must declare \`from\`, the list to pick from, for example \`from = products.choices\` or \`from = claimDesign.versions\``,
      );
    const from = ctx.requireRuntimeExpression(body.from, "from");
    const targets = readPickTargets(body.target, ctx);
    const count = readCount(name, body.count, ctx.stripInterp(body.count));
    const method = readMethod(name, body.method, ctx.stripInterp(body.method));
    const balanceOn = readBalanceOn(name, body.balanceOn, (raw, i) =>
      ctx.requireRuntimeExpression(raw, `balanceOn[${i}]`),
    );
    const when = ctx.unwrapRuntimeExpression(body.when, "when");
    return {
      kind: "pick",
      name,
      from,
      ...(targets !== undefined ? { targets } : {}),
      ...(count !== undefined ? { count } : {}),
      ...(method !== undefined ? { method } : {}),
      ...(balanceOn !== undefined ? { balanceOn } : {}),
      ...(when !== undefined ? { when } : {}),
    };
  },
  verify(resource, ctx) {
    if (resource.targets) {
      if (resource.method === "random")
        ctx.emit({
          path: `${ctx.path}.method`,
          level: "low",
          reason: "A random pick cannot declare least-fill targets",
        });
      verifyTargetDomain(resource, ctx);
    }
    if (resource.balanceOn !== undefined) {
      if (resource.method === "random")
        ctx.emit({
          path: `${ctx.path}.balanceOn`,
          level: "low",
          reason:
            'balanceOn applies only to least fill: a random draw keeps no counts to balance. Remove balanceOn, or leave out method = "random"',
        });
      resource.balanceOn.forEach((entry, i) =>
        verifyBalanceEntry(resource, entry, `${ctx.path}.balanceOn[${i}]`, ctx),
      );
    }
    ctx.scope.declared.set(resource.name, "pick");
  },
});

function readCount(
  name: string,
  raw: unknown,
  value: unknown,
): number | undefined {
  if (raw === undefined) return undefined;
  if (typeof value === "number" && Number.isInteger(value) && value >= 1)
    return value;
  throw new Error(
    `pick "${name}" count must be a whole number of at least 1, such as \`count = 2\``,
  );
}

function readMethod(
  name: string,
  raw: unknown,
  value: unknown,
): PickMethod | undefined {
  if (raw === undefined) return undefined;
  const parsed = PickMethodSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  throw new Error(
    `pick "${name}" method must be "leastFill" or "random", not ${typeof value === "string" ? JSON.stringify(value) : "an expression"}`,
  );
}

function readBalanceOn(
  name: string,
  raw: unknown,
  read: (entry: unknown, index: number) => string,
): string[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length === 0)
    throw new Error(
      `pick "${name}" balanceOn must be a list of one or more expressions, such as \`balanceOn = [gender.value]\``,
    );
  return raw.map(read);
}

/** Whether a type is a yes/no value (an unanswered one may be null). */
function isBoolean(type: ValueType): boolean {
  return type !== "any" && valueTypeAssignable(type, "boolean");
}

function isList(type: ValueType): boolean {
  if (typeof type !== "object") return false;
  if (type.type === "array") return true;
  if (type.type === "union") {
    const options = type.options.filter((option) => option !== "null");
    return options.length > 0 && options.every(isList);
  }
  return false;
}

function isOnly(type: ValueType, ...names: string[]): boolean {
  if (typeof type === "string") return names.includes(type);
  if (type.type !== "union") return false;
  const options = type.options.filter((option) => option !== "null");
  return options.length > 0 && options.every((o) => isOnly(o, ...names));
}

/**
 * A balanceOn entry is a category: a single-choice answer's value, the value
 * of a `var` or `param` that labels its values with `choices`, or a yes/no
 * expression. It reads only what comes before the pick.
 */
function verifyBalanceEntry(
  pick: PickResource,
  entry: string,
  path: string,
  ctx: VerifyContext,
): void {
  const parsed = parseExpression(entry);
  if (!parsed.ok) return; // Reported by the expression checks.
  const resources = ctx.scope.resourceScopes?.resources;
  const type = ctx.expressionType(entry);
  const node = parsed.node;
  const read =
    node.t === "member" &&
    !node.computed &&
    node.prop === "value" &&
    node.obj.t === "ident"
      ? resources?.get(node.obj.name)
      : undefined;
  const coded =
    read?.kind === "radio" ||
    ((read?.kind === "var" || read?.kind === "param") &&
      read.choices !== undefined &&
      !isList(type));
  if (!coded && !isBoolean(type) && type !== "any") {
    const reason = isList(type)
      ? `balanceOn entry \`${entry}\` is a list, such as a multi-choice answer, not a category: balance on whether it holds one choice, such as \`contains(${entry}, 1)\``
      : isOnly(type, "number", "integer")
        ? `balanceOn entry \`${entry}\` is a raw number, not a category: least fill keeps one tally per value, so balance on a band instead, such as a \`var\` with \`choices\` or a yes/no comparison like \`${entry} >= 35\``
        : isOnly(type, "string")
          ? `balanceOn entry \`${entry}\` is free text, not a category: least fill keeps one tally per value, so balance on a coded \`var\` or a yes/no test of the text instead`
          : `balanceOn entry \`${entry}\` is not a category: write a single-choice answer's value, the value of a \`var\` or \`param\` with \`choices\`, or a yes/no expression`;
    ctx.emit({ path, level: "low", reason });
  }
  if (!resources) return;
  const index = ctx.scope.resourceScopes!;
  const own = parsePath(ctx.path);
  for (const name of referencedRootIdentifiers(entry)) {
    const resource = resources.get(name);
    if (!resource || POSITIONLESS.has(resource.kind)) continue;
    if (resource.kind === "forEach" && ctx.scope.enclosingLoops?.has(name))
      continue;
    const at = index.resourcePaths.get(resource);
    if (at !== undefined && comesBefore(parsePath(at), own)) continue;
    ctx.emit({
      path,
      level: "low",
      reason: `balanceOn entry \`${entry}\` reads ${resource.kind} "${name}", which comes after pick "${pick.name}": a pick is made when the respondent reaches it, so balanceOn reads only what is asked or worked out before it. Move the pick after "${name}", or balance on something earlier`,
    });
  }
}

/** `program[3].body[1]` → `[3, 1]`. */
function parsePath(path: string): number[] {
  return [...path.matchAll(/\[(\d+)\]/g)].map((match) => Number(match[1]));
}

/**
 * Whether the element at `a` is finished before the element at `b` starts,
 * in document order. An element that holds `b` is not finished before it.
 */
function comesBefore(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < Math.min(a.length, b.length); i++)
    if (a[i] !== b[i]) return a[i]! < b[i]!;
  return false;
}
