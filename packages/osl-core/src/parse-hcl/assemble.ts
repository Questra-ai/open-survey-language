import {
  AnnotationLiteralError,
  readAnnotations,
  type Annotations,
} from "../shared/annotations.ts";
import { HclAttributeError } from "../shared/name-reference.ts";
import { scanProgramBlocksFlat } from "./scanner.ts";
/**
 * Assembly — pair scanned ordering against hcl2json's structured tree
 * and emit a `Resource[]` in document order.
 *
 * Dispatches per-kind via `RESOURCE_KINDS[kind].fromHcl`. The HclMapContext
 * threaded through every call carries shared helpers (mapChoiceSource, etc.)
 * so per-kind files don't import the parser internals directly.
 *
 * Nested-body resources (`page`, `group`, `forEach`) nest other resources; the
 * scanner recovers each parent's child blocks in document order, and the
 * assembler recurses into the body — looking up children inside the
 * parent's own hcl2json subtree (`forEach.<label>[0].radio.Q1[0]`, etc.)
 * — and attaches the resulting `Resource[]` via a private symbol key for
 * the kind's `fromHcl` to read.
 */
import {
  getResourceKind,
  type HclMapContext,
  type Program,
  type Resource,
} from "../resources/index.ts";
import { isNestedBodyKind, NESTED_BODY_KEY } from "../resources/nested-body.ts";
import { isObject, toNumber as toNumberRaw } from "./helpers.ts";
import {
  bareExpression,
  readContent,
  readPattern,
  readPlainText,
  requireRuntimeExpression,
  stripInterp,
  unwrapRuntimeExpression,
} from "./interp.ts";
import type { ScannedAttribute, ScannedBlock } from "./scanner.ts";
import {
  asConfirmation,
  asValidation,
  mapChoice,
  mapChoiceEntries,
  mapChoiceSource,
  mapValue,
  readElementFields,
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
 * recursion guarantee that, e.g., `radio "Q1"` at the top level and an
 * `radio "Q1"` inside a forEach body don't drain the same hcl2json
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

  if (isNestedBodyKind(block.kind)) {
    const children = block.children ?? [];
    const childCursors = makeCursors();
    const childResources = children.map((child) =>
      assembleBlock(child, body, ctx, childCursors, source),
    );
    (body as Record<string | symbol, unknown>)[NESTED_BODY_KEY] =
      childResources;
  }

  let resource: Resource;
  try {
    resource = spec.fromHcl(block.label, body, ctx) as Resource;
  } catch (e) {
    if (!(e instanceof HclAttributeError)) throw e;
    const location =
      (e.fragment !== undefined
        ? templateSequenceLocation(source, block, e.attribute, e.fragment)
        : undefined) ?? attributeErrorLocation(source, block, e.attribute);
    throw new Error(`${location}${e.message}`);
  }
  return {
    ...resource,
    ...(annotations !== undefined ? { annotations } : {}),
  };
}

/** `survey.osl:L,C-C: ` prefix pointing at one attribute value of a block. */
function attributeErrorLocation(
  source: string | undefined,
  block: ScannedBlock,
  key: string,
): string {
  if (source === undefined) return "";
  const attr = scanProgramBlocksFlat(source)
    .find((candidate) => candidate.offset === block.offset)
    ?.attributes.find((candidate) => candidate.key === key);
  let range = attr?.keyRange;
  if (attr?.valueRange && attr.valueOffset !== undefined) {
    // The value without trailing space or comments.
    const value = source
      .slice(attr.valueOffset, attr.endOffset)
      .replace(/(?:\s|#[^\n]*|\/\/[^\n]*|\/\*[\s\S]*?\*\/)+$/g, "");
    const start = attr.valueRange.start;
    range = {
      start,
      end: { line: start.line, character: start.character + value.length },
    };
  }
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
  const range =
    (fragment !== undefined
      ? templateSequenceRange(source, attr, fragment)
      : undefined) ?? attr.keyRange;
  return `survey.osl:${range.start.line + 1},${range.start.character + 1}-${range.end.character + 1}: `;
}

/**
 * `survey.osl:L,C-C: ` prefix pointing at the first unescaped template
 * sequence in one attribute's value, or undefined when the value has none
 * (a bare expression is written without one).
 */
function templateSequenceLocation(
  source: string | undefined,
  block: ScannedBlock,
  key: string,
  fragment: string,
): string | undefined {
  if (source === undefined) return undefined;
  const attr = scanProgramBlocksFlat(source)
    .find((candidate) => candidate.offset === block.offset)
    ?.attributes.find((candidate) => candidate.key === key);
  const range = attr && templateSequenceRange(source, attr, fragment);
  return range
    ? `survey.osl:${range.start.line + 1},${range.start.character + 1}-${range.end.character + 1}: `
    : undefined;
}

/** The range of the first unescaped `${` or `%{` in an attribute's value. */
function templateSequenceRange(
  source: string,
  attr: ScannedAttribute,
  fragment: string,
): ScannedAttribute["keyRange"] | undefined {
  const start = attr.valueOffset ?? attr.offset;
  const text = source.slice(start, attr.endOffset);
  const escape = fragment[0] === "$" ? "\\$" : "%";
  // A slot that holds only text (`${"$"}`, `${"US$"}`) is read as that text.
  const onlyText = String.raw`~?\s*"(?:[^"\\$%]|\\.|[$%](?!\{))*"\s*~?\}`;
  const at = text.search(
    new RegExp(`(?<!${escape})${escape}\\{(?!${onlyText})`),
  );
  if (at < 0) return undefined;
  const before = source.slice(0, start + at);
  const line = before.split("\n").length - 1;
  const character = before.length - (before.lastIndexOf("\n") + 1);
  return {
    start: { line, character },
    end: { line, character: character + fragment.length },
  };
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
    readPlainText,
    readPattern,
    bareExpression,
    readElementFields,
    mapChoiceSource,
    mapChoiceEntries,
    mapChoice,
    asValidation,
    asConfirmation,
  };
  return ctx;
}
