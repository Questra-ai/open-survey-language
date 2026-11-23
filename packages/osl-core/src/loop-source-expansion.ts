/**
 * Finite `forEach.over` expansion for consumers that cannot iterate at runtime.
 *
 * Hosts without runtime array iteration need a
 * compile-time-known slot list with per-slot visibility predicates — the
 * same model as `expandChoiceSource` for dynamic choice lists.
 */

import { varHoldsList } from "./resources/var.ts";
import {
  expandChoiceSource,
  type ChoiceSourceRegistry,
} from "./choice-source-expansion.ts";
import {
  parseExpression,
  type Node as OslExpressionNode,
} from "./expressions/index.ts";
import { renderExpression } from "./expressions/render.ts";
import type {
  Choice,
  ChoiceEntriesSource,
  VarResource,
  PickResource,
} from "./types.ts";
import { flattenChoices } from "./shared/choice.ts";

export type LoopSlotProvenance =
  | { kind: "grid-row"; gridName: string }
  | { kind: "grid-column"; gridName: string }
  | { kind: "input-choice"; sourceName: string }
  /** Inline / array-var choice literals with no originating resource. */
  | { kind: "array-literal" };

/** One pass of the loop; its `when` says when the pass runs. */
export type LoopSlot = Choice & {
  provenance?: LoopSlotProvenance;
};

export type LoopExpansion =
  | {
      kind: "finite-slots";
      slots: LoopSlot[];
      /** The loop whose passes these are; `<loopName>.item` is a slot's item. */
      loopName: string;
      /** True when the source expression (or aliased var) wraps `shuffle(...)`. */
      randomizeOrder?: boolean;
    }
  /**
   * What a `pick` gave the respondent: its items (`<pick>.value`), or the
   * tasks of the version it gave (`<pick>.value[0].tasks`). Known only once
   * the respondent is given the pick.
   */
  | {
      kind: "picked";
      pickName: string;
      of: "items" | "tasks";
      when?: string;
    }
  | {
      kind: "unsupported";
      reason: string;
    };

export interface LoopExpansionRegistry extends ChoiceSourceRegistry {
  picks?: ReadonlyMap<string, PickResource>;
  varResources?: ReadonlyMap<string, VarResource>;
}

export function expandLoopSource(
  over: string,
  loopName: string,
  ctx: LoopExpansionRegistry,
): LoopExpansion {
  const picked = resolvePicked(over, ctx.picks, ctx.varResources);
  if (picked) return { kind: "picked", ...picked };

  const parsed = parseExpression(over);
  if (!parsed.ok) {
    return {
      kind: "unsupported",
      reason: `expression parse failed: ${parsed.error}`,
    };
  }

  if (parsed.node.t === "cond") {
    const altRendered = renderExpression(parsed.node.alt).trim();
    if (altRendered === "null" || altRendered === "undefined") {
      const inner = expandLoopSource(
        renderExpression(parsed.node.cons),
        loopName,
        ctx,
      );
      const gate = renderExpression(parsed.node.test);
      if (inner.kind === "picked") {
        return { ...inner, when: mergeWhen(inner.when, gate) };
      }
      if (inner.kind !== "finite-slots") return inner;
      return {
        kind: "finite-slots",
        loopName,
        slots: inner.slots.map((slot) => ({
          ...slot,
          when: mergeWhen(slot.when, gate),
        })),
      };
    }

    const consBranch = expandLoopSource(
      renderExpression(parsed.node.cons),
      loopName,
      ctx,
    );
    const altBranch = expandLoopSource(altRendered, loopName, ctx);
    if (
      consBranch.kind === "finite-slots" &&
      altBranch.kind === "finite-slots"
    ) {
      const gate = renderExpression(parsed.node.test);
      const negateGate = `!(${gate})`;
      const provenance = inferProvenance(parsed.node, ctx);
      return {
        kind: "finite-slots",
        loopName,
        slots: [
          ...consBranch.slots.map((slot) => ({
            ...slot,
            provenance: slot.provenance ?? provenance,
            when: mergeWhen(slot.when, gate),
          })),
          ...altBranch.slots.map((slot) => ({
            ...slot,
            provenance: slot.provenance ?? provenance,
            when: mergeWhen(slot.when, negateGate),
          })),
        ],
      };
    }
  }

  const expanded = expandChoiceSource(
    { kind: "expression", expression: over } satisfies ChoiceEntriesSource,
    ctx,
  );
  const listed =
    expanded.kind === "insert"
      ? ctx.choiceLists.get(expanded.listName)?.choices
      : expanded.kind === "static"
        ? expanded.choices
        : undefined;
  if (!listed) {
    return {
      kind: "unsupported",
      reason:
        expanded.kind === "unsupported"
          ? expanded.reason
          : "loop source must resolve to a finite enumerable expression",
    };
  }

  const provenance = inferProvenance(parsed.node, ctx);
  const randomizeOrder = detectRandomizeOrder(over, parsed.node, ctx);
  return {
    kind: "finite-slots",
    loopName,
    randomizeOrder,
    slots: flattenChoices<Choice>(listed).map((choice) => ({
      ...choice,
      provenance,
    })),
  };
}

function resolvePicked(
  expression: string,
  picks: ReadonlyMap<string, PickResource> | undefined,
  varResources: ReadonlyMap<string, VarResource> | undefined,
  depth = 0,
): { pickName: string; of: "items" | "tasks" } | undefined {
  if (!picks || depth > 4) return undefined;
  const trimmed = expression.trim();

  // `<pick>.value`, or `<pick>.value[<n>].tasks` for a version's tasks.
  const pickMatch = trimmed.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\.value(\[\s*\d+\s*\]\.tasks)?$/,
  );
  if (pickMatch && picks.has(pickMatch[1]!))
    return { pickName: pickMatch[1]!, of: pickMatch[2] ? "tasks" : "items" };

  // A var's value: `over = order.value`, where `order` holds what a pick gave.
  const identMatch = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\.value$/);
  if (identMatch) {
    const varResource = varResources?.get(identMatch[1]!);
    if (varResource && "expression" in varResource)
      return resolvePicked(
        varResource.expression,
        picks,
        varResources,
        depth + 1,
      );
  }
  return undefined;
}

function inferProvenance(
  node: OslExpressionNode,
  ctx: ChoiceSourceRegistry,
): LoopSlotProvenance | undefined {
  const source =
    node.t === "call" &&
    node.callee.t === "ident" &&
    node.callee.name === "shuffle" &&
    node.args[0]
      ? node.args[0]
      : node.t === "listFor"
        ? node.source
        : node;
  if (source.t === "member" && source.obj.t === "ident") {
    const owner = source.obj.name;
    if (source.prop === "rows" && ctx.grids.has(owner)) {
      return { kind: "grid-row", gridName: owner };
    }
    if (source.prop === "columns" && ctx.grids.has(owner)) {
      return { kind: "grid-column", gridName: owner };
    }
    if (source.prop === "selected") {
      return { kind: "input-choice", sourceName: owner };
    }
    if (
      source.prop === "choices" &&
      (ctx.choiceInputs.has(owner) ||
        ctx.choiceLists.has(owner) ||
        ctx.choiceVars.has(owner))
    ) {
      return { kind: "input-choice", sourceName: owner };
    }
    if (source.prop === "value") {
      const varResource = ctx.varResources?.get(owner);
      if (varResource && varHoldsList(varResource))
        return { kind: "array-literal" };
    }
  }
  if (source.t === "arr") {
    return { kind: "array-literal" };
  }
  return undefined;
}

function detectRandomizeOrder(
  over: string,
  node: OslExpressionNode,
  ctx: LoopExpansionRegistry,
): boolean {
  if (expressionIsShuffle(node)) return true;
  const trimmed = over.trim();
  const ident = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\.value$/);
  if (!ident) return false;
  const varResource = ctx.varResources?.get(ident[1]!);
  if (!varResource || !varHoldsList(varResource)) return false;
  const parsed = parseExpression(varResource.expression);
  return parsed.ok ? expressionIsShuffle(parsed.node) : false;
}

function expressionIsShuffle(node: OslExpressionNode): boolean {
  return (
    node.t === "call" &&
    node.callee.t === "ident" &&
    node.callee.name === "shuffle"
  );
}

function mergeWhen(existing: string | undefined, added: string): string {
  return existing ? `(${existing}) && (${added})` : added;
}
