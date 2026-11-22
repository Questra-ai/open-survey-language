/**
 * Finite `forEach.over` expansion for consumers that cannot iterate at runtime.
 *
 * Hosts without runtime array iteration need a
 * compile-time-known slot list with per-slot visibility predicates — the
 * same model as `expandChoiceSource` for dynamic choice lists.
 */

import {
  expandChoiceSource,
  type ChoiceSourceRegistry,
} from "./choice-source-expansion.ts";
import {
  parseExpression,
  type Node as OslExpressionNode,
} from "./expressions/index.ts";
import type {
  Choice,
  ChoiceSource,
  VarResource,
  SampleResource,
} from "./types.ts";

export type LoopSlotProvenance =
  | { kind: "matrix-row"; matrixName: string }
  | { kind: "matrix-col"; matrixName: string }
  | { kind: "input-choice"; sourceName: string }
  /** Inline / array-var choice literals with no originating resource. */
  | { kind: "array-literal" };

export type LoopSlot = Choice & {
  showIf?: string;
  provenance?: LoopSlotProvenance;
};

export type LoopExpansion =
  | {
      kind: "finite-slots";
      slots: LoopSlot[];
      iterVar: string;
      /** True when the source expression (or aliased var) wraps `shuffle(...)`. */
      randomizeOrder?: boolean;
    }
  | {
      kind: "sample-assignment";
      sampleName: string;
      showIf?: string;
    }
  | {
      kind: "unsupported";
      reason: string;
    };

export interface LoopExpansionRegistry extends ChoiceSourceRegistry {
  samples?: ReadonlyMap<string, SampleResource>;
  varResources?: ReadonlyMap<string, VarResource>;
}

export function expandLoopSource(
  over: string,
  iterVar: string,
  ctx: LoopExpansionRegistry,
): LoopExpansion {
  const sampleName = resolveSampleAssignment(
    over,
    ctx.samples,
    ctx.varResources,
  );
  if (sampleName) {
    return { kind: "sample-assignment", sampleName };
  }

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
        iterVar,
        ctx,
      );
      const gate = renderExpression(parsed.node.test);
      if (inner.kind === "sample-assignment") {
        return { ...inner, showIf: mergeShowIf(inner.showIf, gate) };
      }
      if (inner.kind !== "finite-slots") return inner;
      return {
        kind: "finite-slots",
        iterVar,
        slots: inner.slots.map((slot) => ({
          ...slot,
          showIf: mergeShowIf(slot.showIf, gate),
        })),
      };
    }

    const consBranch = expandLoopSource(
      renderExpression(parsed.node.cons),
      iterVar,
      ctx,
    );
    const altBranch = expandLoopSource(altRendered, iterVar, ctx);
    if (
      consBranch.kind === "finite-slots" &&
      altBranch.kind === "finite-slots"
    ) {
      const gate = renderExpression(parsed.node.test);
      const negateGate = `!(${gate})`;
      const provenance = inferProvenance(parsed.node, ctx);
      return {
        kind: "finite-slots",
        iterVar,
        slots: [
          ...consBranch.slots.map((slot) => ({
            ...slot,
            provenance: slot.provenance ?? provenance,
            showIf: mergeShowIf(slot.showIf, gate),
          })),
          ...altBranch.slots.map((slot) => ({
            ...slot,
            provenance: slot.provenance ?? provenance,
            showIf: mergeShowIf(slot.showIf, negateGate),
          })),
        ],
      };
    }
  }

  const expanded = expandChoiceSource(
    { kind: "expression", expression: over } satisfies ChoiceSource,
    ctx,
  );
  if (expanded.kind !== "static") {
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
    iterVar,
    randomizeOrder,
    slots: expanded.choices.map((choice) => ({
      ...choice,
      provenance,
    })),
  };
}

function resolveSampleAssignment(
  expression: string,
  samples: ReadonlyMap<string, SampleResource> | undefined,
  varResources: ReadonlyMap<string, VarResource> | undefined,
  depth = 0,
): string | undefined {
  if (!samples || depth > 4) return undefined;
  const trimmed = expression.trim();

  const flattenMatch = trimmed.match(
    /^flatten\(\s*([A-Za-z_][A-Za-z0-9_]*)\.(assigned|items)\s*\)$/,
  );
  if (flattenMatch && samples.has(flattenMatch[1]!)) {
    // Flattened assignment arrays are expanded as guarded finite slots, not
    // round-based `<sample>.assigned` loops.
    return undefined;
  }

  const memberMatch = trimmed.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\.(assigned|items)$/,
  );
  if (memberMatch && samples.has(memberMatch[1]!)) return memberMatch[1]!;

  const identMatch = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)$/);
  if (identMatch) {
    const name = identMatch[1]!;
    if (samples.has(name)) return name;
    const varResource = varResources?.get(name);
    if (varResource && "expression" in varResource) {
      const inner = varResource.expression.trim();
      if (/^flatten\s*\(/.test(inner)) return undefined;
      return resolveSampleAssignment(inner, samples, varResources, depth + 1);
    }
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
    if (source.prop === "rows" && ctx.matrices.has(owner)) {
      return { kind: "matrix-row", matrixName: owner };
    }
    if (source.prop === "cols" && ctx.matrices.has(owner)) {
      return { kind: "matrix-col", matrixName: owner };
    }
    if (source.prop === "selected") {
      return { kind: "input-choice", sourceName: owner };
    }
    if (source.prop === "items" && ctx.samples?.has(owner)) {
      return { kind: "input-choice", sourceName: owner };
    }
  }
  if (source.t === "ident") {
    if (
      ctx.choiceInputs.has(source.name) ||
      ctx.choiceLists.has(source.name) ||
      ctx.choiceVars.has(source.name)
    ) {
      return { kind: "input-choice", sourceName: source.name };
    }
    const varResource = ctx.varResources?.get(source.name);
    if (varResource && varResource.type === "array") {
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
  const ident = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)$/);
  if (!ident) return false;
  const varResource = ctx.varResources?.get(ident[1]!);
  if (
    !varResource ||
    varResource.type !== "array" ||
    !("expression" in varResource)
  ) {
    return false;
  }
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

function mergeShowIf(existing: string | undefined, added: string): string {
  return existing ? `(${existing}) && (${added})` : added;
}

function renderExpression(node: OslExpressionNode): string {
  switch (node.t) {
    case "lit":
      return JSON.stringify(node.v);
    case "ident":
      return node.name;
    case "member":
      return node.computed
        ? `${renderExpression(node.obj)}[${node.prop}]`
        : `${renderExpression(node.obj)}.${node.prop}`;
    case "call":
      return `${renderExpression(node.callee)}(${node.args.map(renderExpression).join(", ")})`;
    case "unary":
      return `${node.op}${renderExpression(node.arg)}`;
    case "bin":
      return `${renderExpression(node.left)} ${node.op} ${renderExpression(node.right)}`;
    case "log":
      return node.children
        .map((child) => renderExpression(child))
        .join(` ${node.op} `);
    case "cond":
      return `${renderExpression(node.test)} ? ${renderExpression(node.cons)} : ${renderExpression(node.alt)}`;
    case "arr":
      return `[${node.items.map(renderExpression).join(", ")}]`;
    case "obj":
      return `{ ${node.entries
        .map(([key, value]) => `${key}: ${renderExpression(value)}`)
        .join(", ")} }`;
    case "arrow":
      return `(${node.params.join(", ")}) => ${renderExpression(node.body)}`;
    case "listFor": {
      const filter = node.filter ? ` if ${renderExpression(node.filter)}` : "";
      return `[for ${node.valueVar} in ${renderExpression(node.source)} : ${renderExpression(node.body)}${filter}]`;
    }
    case "objectFor": {
      const filter = node.filter ? ` if ${renderExpression(node.filter)}` : "";
      const spread = node.grouping ? "..." : "";
      return `{for ${node.valueVar} in ${renderExpression(node.source)} : ${renderExpression(node.keyExpr)} => ${renderExpression(node.valueExpr)}${spread}${filter}}`;
    }
    case "tpl":
      return node.quasis
        .map((quasi, index) =>
          index < node.exprs.length
            ? `${JSON.stringify(quasi).slice(1, -1)}\${${renderExpression(node.exprs[index]!)}}`
            : JSON.stringify(quasi).slice(1, -1),
        )
        .join("");
    case "unknown":
      return node.raw;
  }
}
