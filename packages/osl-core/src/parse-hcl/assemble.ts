import {
  resourceReferenceName,
  resourceReferenceSource,
} from "../shared/resource-reference.ts";
import { dynamicFieldInventory } from "../shared/dynamic-fields.ts";
import {
  AnnotationLiteralError,
  readAnnotations,
  type Annotations,
} from "../shared/annotations.ts";
import { RESOURCE_KINDS } from "../resources/index.ts";
import { scanProgramBlocksFlat } from "./scanner.ts";
import { readTranslations, type Translations } from "../shared/translations.ts";
/**
 * Assembly — pair scanned ordering against hcl2json's structured tree
 * and emit a `Resource[]` in document order.
 *
 * Dispatches per-kind via `RESOURCE_KINDS[kind].fromHcl`. The HclMapContext
 * threaded through every call carries shared helpers (mapChoiceSource, etc.)
 * so per-kind files don't import the parser internals directly.
 *
 * Nested-body resources (`forEach`, `group`) nest other resources; the
 * scanner recovers each parent's child blocks in document order, and the
 * assembler recurses into the body — looking up children inside the
 * parent's own hcl2json subtree (`forEach.<label>[0].oneOf.Q1[0]`, etc.)
 * — and attaches the resulting `Resource[]` via a private symbol key for
 * the kind's `fromHcl` to read.
 */
import { FOREACH_BODY_KEY } from "../resources/for-each.ts";
import { GROUP_BODY_KEY } from "../resources/group.ts";
import { PAGE_AFTER_MESSAGE } from "../resources/page.ts";
import {
  FUNCTION_BODY_KEY,
  mapFunctionBodyItems,
  type ScannedFunctionStmt,
} from "../resources/function-statements.ts";
import {
  getResourceKind,
  type HclMapContext,
  type Program,
  type Resource,
} from "../resources/index.ts";
import {
  isNestedBodyKind,
  isStatementBodyKind,
} from "../resources/nested-body.ts";
import { isObject, toNumber as toNumberRaw } from "./helpers.ts";
import {
  readContent,
  requireRuntimeExpression,
  stripInterp,
  unwrapRuntimeExpression,
} from "./interp.ts";
import type { ScannedBlock } from "./scanner.ts";
import {
  asInputSpec,
  asValidation,
  mapChoice,
  mapChoiceSource,
  mapComputeChoice,
  mapExternalSource,
  mapMatrixAnswer,
  mapValue,
  readResourceTags,
} from "./shared-mappers.ts";

type Cursors = {
  anon: Map<string, number>;
  named: Map<string, number>;
};

function makeCursors(): Cursors {
  return { anon: new Map(), named: new Map() };
}

export function assembleProgram(
  blockOrder: ReadonlyArray<ScannedBlock>,
  tree: Record<string, unknown>,
  source?: string,
): Program {
  const ctx = makeHclMapContext();
  const cursors = makeCursors();
  return blockOrder.map((block) =>
    assembleBlock(block, tree, ctx, cursors, source),
  );
}

/**
 * Assemble one scanned block against `treeNode` (the hcl2json subtree
 * containing the block's per-kind grouping). Per-frame `cursors` drain
 * repeated kind+label slots in order — fresh cursors at each forEach
 * recursion guarantee that, e.g., `oneOf "Q1"` at the top level and an
 * `oneOf "Q1"` inside a forEach body don't drain the same hcl2json
 * array.
 */
function assembleBlock(
  block: ScannedBlock,
  treeNode: Record<string, unknown>,
  ctx: HclMapContext,
  cursors: Cursors,
  source?: string,
): Resource {
  const spec = getResourceKind(block.kind);
  if (!spec) {
    throw new Error(`Unknown resource kind: ${block.kind}`);
  }

  let body: Record<string, unknown>;
  if (spec.authoring === "anonymous") {
    const arr = treeNode[block.kind];
    if (!Array.isArray(arr)) {
      throw new Error(
        `Expected hcl2json tree to contain an array under \`${block.kind}\``,
      );
    }
    const idx = cursors.anon.get(block.kind) ?? 0;
    const candidate = arr[idx];
    if (!isObject(candidate)) {
      throw new Error(
        `Could not locate ${block.kind}[${idx}] in hcl2json tree`,
      );
    }
    cursors.anon.set(block.kind, idx + 1);
    body = candidate;
  } else {
    if (!block.label) {
      throw new Error(
        `Resource \`${block.kind}\` requires a label (e.g. \`${block.kind} "Name" {}\`)`,
      );
    }
    const byLabel = treeNode[block.kind];
    if (!isObject(byLabel)) {
      throw new Error(
        `Expected hcl2json tree to contain an object under \`${block.kind}\``,
      );
    }
    const candidates = byLabel[block.label];
    if (!Array.isArray(candidates)) {
      throw new Error(
        `Could not find \`${block.kind} "${block.label}"\` in hcl2json tree`,
      );
    }
    const cursorKey = `${block.kind}:${block.label}`;
    const idx = cursors.named.get(cursorKey) ?? 0;
    const candidate = candidates[idx];
    if (!isObject(candidate)) {
      throw new Error(
        `Could not locate ${block.kind} "${block.label}"[${idx}] in hcl2json tree`,
      );
    }
    cursors.named.set(cursorKey, idx + 1);
    body = candidate;
  }

  // Reject removed resource placement fields without touching meaningful nested labels.
  const hasField = (schema: unknown, key: string): boolean => {
    const s = schema as {
      shape?: Record<string, unknown>;
      options?: unknown[];
    };
    return (
      !!s.shape?.[key] || !!s.options?.some((option) => hasField(option, key))
    );
  };
  if (body.minDwellSeconds !== undefined) {
    const range =
      source === undefined
        ? undefined
        : scanProgramBlocksFlat(source)
            .find((candidate) => candidate.offset === block.offset)
            ?.attributes.find((attr) => attr.key === "minDwellSeconds")
            ?.keyRange;
    const location = range
      ? `survey.osl:${range.start.line + 1},${range.start.character + 1}-${range.end.character + 1}: `
      : "";
    throw new Error(
      `${location}minDwellSeconds is not supported; use page telemetry elapsedSeconds in an existing expression where appropriate`,
    );
  }
  if (block.kind === "page" && body.after !== undefined)
    throw new Error(
      `${attributeErrorLocation(source, block, "after")}${PAGE_AFTER_MESSAGE}`,
    );
  if (body.contested !== undefined)
    throw new Error(
      "`contested` is not an OSL attribute; reviewer annotations are not part of a definition — remove it",
    );
  if (body.source !== undefined && !hasField(spec.schema, "source"))
    throw new Error(
      "`source` is not an attribute of this resource; a definition carries no questionnaire source mapping — remove it",
    );
  for (const key of ["section", "slot", "label"]) {
    if (body[key] !== undefined && !hasField(spec.schema, key))
      throw new Error(
        `Resource placement ${key} is not supported; declare a page and use page = Name.id`,
      );
  }
  if (source !== undefined) {
    const scanned = scanProgramBlocksFlat(source).find(
      (candidate) => candidate.offset === block.offset,
    );
    for (const site of dynamicFieldInventory(
      spec.schema,
      new Set(RESOURCE_KINDS.map((kind) => kind.schema)),
    )) {
      if (site.contract.kind !== "reference") continue;
      const attr = scanned?.attributes.find((attr) => attr.key === site.path);
      if (!attr) continue;
      const raw = source
        .slice(attr.valueOffset ?? attr.offset, attr.endOffset)
        .replace(/(?:\s|#[^\n]*|\/\/[^\n]*|\/\*[\s\S]*?\*\/)+$/g, "")
        .trim();
      if (!resourceReferenceName(raw)) {
        const pos = attr.valueRange ?? attr.range;
        throw new Error(
          `survey.osl:${pos.start.line + 1},${pos.start.character + 1}-${pos.end.character + 1}: ${site.path} requires a native ${site.contract.targetKind} identity reference (${resourceReferenceSource("Intro")}), without quotes; bare page references must use .id`,
        );
      }
    }
  }

  // Annotations are opaque literals on every kind; map them once, here, so no
  // per-kind mapper can reinterpret them as expressions or content.
  let annotations: Annotations | undefined;
  if (body.annotations !== undefined) {
    try {
      annotations = readAnnotations(body.annotations);
    } catch (e) {
      if (!(e instanceof AnnotationLiteralError)) throw e;
      throw new Error(
        `${annotationErrorLocation(source, block, e.fragment)}${e.message}`,
      );
    }
    const { annotations: _mapped, ...rest } = body;
    body = rest;
  }

  // Inline translations are likewise one shared attribute on every kind.
  let translations: Translations | undefined;
  if (body.translations !== undefined) {
    try {
      translations = readTranslations(body.translations, readContent);
    } catch (e) {
      throw new Error(
        `${attributeErrorLocation(source, block, "translations")}${e instanceof Error ? e.message : String(e)}`,
      );
    }
    const { translations: _mapped, ...rest } = body;
    body = rest;
  }

  if (isNestedBodyKind(block.kind)) {
    const children = block.children ?? [];
    if (children.some((child) => child.kind === "page"))
      throw new Error("page declarations must be top-level");
    const childCursors = makeCursors();
    const childResources = children.map((child) =>
      assembleBlock(child, body, ctx, childCursors, source),
    );
    const bodyKey =
      block.kind === "forEach" ? FOREACH_BODY_KEY : GROUP_BODY_KEY;
    (body as Record<string | symbol, unknown>)[bodyKey] = childResources;
  }

  if (isStatementBodyKind(block.kind)) {
    const stmtCursors = makeCursors();
    const scanned = attachStmtBodies(block.statements ?? [], body, stmtCursors);
    const items = mapFunctionBodyItems(
      scanned,
      block.returnOffsets ?? [],
      body["return"],
      ctx,
      `function "${block.label ?? "?"}"`,
    );
    (body as Record<string | symbol, unknown>)[FUNCTION_BODY_KEY] = items;
  }

  const resource = spec.fromHcl(block.label, body, ctx) as Resource;
  return {
    ...resource,
    ...(annotations !== undefined ? { annotations } : {}),
    ...(translations !== undefined ? { translations } : {}),
  };
}

/** `survey.osl:L,C-C: ` prefix pointing at one attribute key of a block. */
function attributeErrorLocation(
  source: string | undefined,
  block: ScannedBlock,
  key: string,
): string {
  if (source === undefined) return "";
  const range = scanProgramBlocksFlat(source)
    .find((candidate) => candidate.offset === block.offset)
    ?.attributes.find((candidate) => candidate.key === key)?.keyRange;
  return range
    ? `survey.osl:${range.start.line + 1},${range.start.character + 1}-${range.end.character + 1}: `
    : "";
}

/**
 * `survey.osl:L,C-C: ` prefix for an annotation mapping error. Points at the
 * first unescaped template sequence inside the attribute when there is one,
 * otherwise at the `annotations` key.
 */
function annotationErrorLocation(
  source: string | undefined,
  block: ScannedBlock,
  fragment: string | undefined,
): string {
  if (source === undefined) return "";
  const attr = scanProgramBlocksFlat(source)
    .find((candidate) => candidate.offset === block.offset)
    ?.attributes.find((candidate) => candidate.key === "annotations");
  if (!attr) return "";
  let range = attr.keyRange;
  if (fragment !== undefined) {
    const start = attr.valueOffset ?? attr.offset;
    const text = source.slice(start, attr.endOffset);
    const escape = fragment[0] === "$" ? "\\$" : "%";
    const at = text.search(new RegExp(`(?<!${escape})${escape}\\{`));
    if (at >= 0) {
      const before = source.slice(0, start + at);
      const line = before.split("\n").length - 1;
      const character = before.length - (before.lastIndexOf("\n") + 1);
      range = {
        start: { line, character },
        end: { line, character: character + fragment.length },
      };
    }
  }
  return `survey.osl:${range.start.line + 1},${range.start.character + 1}-${range.end.character + 1}: `;
}

/**
 * Walk scanned function statements and attach the matching hcl2json body
 * object onto each (and recurse for nested if/for/while).
 */
function attachStmtBodies(
  stmts: ReadonlyArray<ScannedFunctionStmt>,
  treeNode: Record<string, unknown>,
  cursors: Cursors,
): ScannedFunctionStmt[] {
  return stmts.map((stmt) => {
    const body = takeStmtBody(stmt, treeNode, cursors);
    const children =
      stmt.children !== undefined
        ? attachStmtBodies(stmt.children, body, makeCursors())
        : undefined;
    return {
      ...stmt,
      body,
      ...(children !== undefined ? { children } : {}),
    };
  });
}

function takeStmtBody(
  stmt: ScannedFunctionStmt,
  treeNode: Record<string, unknown>,
  cursors: Cursors,
): Record<string, unknown> {
  const namedKinds = new Set(["param", "local", "call", "function"]);
  if (namedKinds.has(stmt.kind)) {
    if (!stmt.label) {
      throw new Error(
        `\`${stmt.kind}\` requires a label (e.g. ${stmt.kind} "Name" {})`,
      );
    }
    const byLabel = treeNode[stmt.kind];
    if (!isObject(byLabel)) {
      throw new Error(
        `Expected hcl2json tree to contain an object under \`${stmt.kind}\``,
      );
    }
    const candidates = byLabel[stmt.label];
    if (!Array.isArray(candidates)) {
      throw new Error(
        `Could not find \`${stmt.kind} "${stmt.label}"\` in function body`,
      );
    }
    const cursorKey = `${stmt.kind}:${stmt.label}`;
    const idx = cursors.named.get(cursorKey) ?? 0;
    const candidate = candidates[idx];
    if (!isObject(candidate)) {
      throw new Error(
        `Could not locate ${stmt.kind} "${stmt.label}"[${idx}] in function body`,
      );
    }
    cursors.named.set(cursorKey, idx + 1);
    return candidate;
  }

  const arr = treeNode[stmt.kind];
  if (!Array.isArray(arr)) {
    throw new Error(
      `Expected hcl2json tree to contain an array under \`${stmt.kind}\``,
    );
  }
  const idx = cursors.anon.get(stmt.kind) ?? 0;
  const candidate = arr[idx];
  if (!isObject(candidate)) {
    throw new Error(`Could not locate ${stmt.kind}[${idx}] in function body`);
  }
  cursors.anon.set(stmt.kind, idx + 1);
  return candidate;
}

function makeHclMapContext(): HclMapContext {
  const ctx: HclMapContext = {
    isObject,
    toNumber: (v) => toNumberRaw(v, stripInterp),
    stripInterp,
    mapValue,
    unwrapRuntimeExpression,
    requireRuntimeExpression,
    readContent,
    readResourceTags,
    mapChoiceSource,
    mapChoice,
    mapComputeChoice,
    mapExternalSource,
    mapMatrixAnswer,
    asInputSpec,
    asValidation,
  };
  return ctx;
}
