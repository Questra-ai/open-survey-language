import { isNestedBodyKind } from "../resources/nested-body.ts";
import { createTextIndex } from "../source.ts";
import {
  scanPickTargets,
  scanProgramSource,
  scanTopLevelBlocks,
  scanProgramBlocksFlat,
  scanBlockAttributes,
  skipTriviaLike,
  findMatchingBrace,
} from "./scanner.ts";
import type { ScannedSourceBlock } from "./scanner.ts";

function blockLabel(block: { kind: string; label?: string }): string {
  return block.label ? `${block.kind}["${block.label}"]` : block.kind;
}

function lineNumber(block: ScannedSourceBlock | undefined): number | undefined {
  if (!block) return undefined;
  return block.range.start.line + 1;
}

function sourceBlockInRange(
  hcl: string,
  start: number,
  end: number,
  index: number,
) {
  const inner = scanProgramSource(hcl.slice(start, end));
  return inner[index];
}

/**
 * Map an internal verifier path (`program[1].when`, …) to a OSL source path
 * (`radio["A1"].when`, …) and an optional 1-based source line.
 */
export function formatSourcePath(
  hcl: string,
  programPath: string,
): { path: string; line?: number } {
  const root = /^program\[(\d+)\](.*)$/.exec(programPath);
  if (!root) return { path: programPath };

  const blocks = scanProgramSource(hcl);
  const topBlocks = scanTopLevelBlocks(hcl);
  const topIndex = Number(root[1]);
  let remainder = root[2] ?? "";

  let sourceBlock = blocks[topIndex];
  let scannedBlock = topBlocks[topIndex];
  if (!sourceBlock) return { path: programPath };

  let display = blockLabel(sourceBlock);
  let lineBlock = sourceBlock;

  while (remainder) {
    const body = /^\.body\[(\d+)\](.*)$/.exec(remainder);
    if (body) {
      const child = scannedBlock?.children?.[Number(body[1])];
      if (!child) break;
      display = blockLabel(child);
      scannedBlock = child;
      remainder = body[2] ?? "";
      if (isNestedBodyKind(sourceBlock.kind)) {
        const inner = sourceBlockInRange(
          hcl,
          sourceBlock.openBraceOffset + 1,
          sourceBlock.closeBraceOffset,
          Number(body[1]!),
        );
        if (inner) {
          sourceBlock = inner;
          lineBlock = inner;
        }
      }
      continue;
    }

    const field = /^\.([A-Za-z_][A-Za-z0-9_]*)(.*)$/.exec(remainder);
    if (field) {
      const fieldName = field[1]!;
      display += `.${fieldName}`;
      remainder = field[2] ?? "";
      const attr = sourceBlock.attributes.find(
        (entry) => entry.key === fieldName,
      );
      if (attr) {
        lineBlock = sourceBlock;
      }

      const index = /^\[(\d+)\](.*)$/.exec(remainder);
      if (index) {
        display += `[${index[1]}]`;
        remainder = index[2] ?? "";
      }
      continue;
    }

    break;
  }

  return { path: display, line: lineNumber(lineBlock) };
}

const PROGRAM_PATH_RE =
  /program\[\d+\](?:\.(?:body\[\d+\]|[A-Za-z_][A-Za-z0-9_]*(?:\[\d+\])?))*/g;

/** Rewrite `program[N]…` fragments inside verifier messages to source paths. */
export function formatProgramPathReferences(hcl: string, text: string): string {
  return text.replace(
    PROGRAM_PATH_RE,
    (match) => formatSourcePath(hcl, match).path,
  );
}

export function localizeVerifierFinding(
  hcl: string,
  finding: { path: string; reasons: string[] },
): { path: string; message: string; line?: number } {
  const { path, line } = formatSourcePath(hcl, finding.path);
  const message = formatProgramPathReferences(hcl, finding.reasons.join("; "));
  return line === undefined ? { path, message } : { path, message, line };
}

/** Source range for a normalized resource path, including nested bodies and constraint fields. */
export function sourceRangeForProgramPath(
  text: string,
  path: string,
): import("../contracts.ts").Range | undefined {
  const root = /^program\[(\d+)\](.*)$/.exec(path);
  if (!root) return undefined;
  let block = scanTopLevelBlocks(text)[Number(root[1])];
  let rest = root[2] ?? "";
  while (block) {
    const body = /^\.body\[(\d+)\](.*)$/.exec(rest);
    if (!body) break;
    block = block.children?.[Number(body[1])];
    rest = body[2] ?? "";
  }
  if (!block) return undefined;
  const source = scanProgramBlocksFlat(text).find(
    (b) => b.offset === block!.offset,
  );
  if (!source) return undefined;
  const target = /^\.targets\[(\d+)\](?:\.(\w+))?/.exec(rest);
  if (target && source.kind === "pick") {
    // The HCL tree groups blocks by label. readPickTargets normalizes them in key order.
    const blocks = scanPickTargets(text, source).sort((a, b) =>
      (a.label ?? "") < (b.label ?? "")
        ? -1
        : (a.label ?? "") > (b.label ?? "")
          ? 1
          : 0,
    );
    const block = blocks[Number(target[1])];
    if (block)
      return (
        block.attributes.find((a) => a.key === target[2])?.valueRange ??
        block.labelRange ??
        block.kindRange
      );
  }
  const field = /^\.([A-Za-z][A-Za-z0-9_]*)(.*)$/.exec(rest);
  if (!field) return source.labelRange ?? source.kindRange;
  let attr = source.attributes.find((a) => a.key === field[1]);
  if (!attr) return source.labelRange ?? source.kindRange;
  rest = field[2] ?? "";
  const index = createTextIndex(text);
  let start = attr.valueOffset ?? attr.offset;
  let end = attr.endOffset;
  while (rest) {
    const item = /^\[(\d+)\](.*)$/.exec(rest);
    if (item && text[start] === "[") {
      let count = 0;
      let found = false;
      for (let i = start + 1; i < end; i++) {
        const skipped = skipTriviaLike(text, i);
        if (skipped !== i) {
          i = skipped - 1;
          continue;
        }
        if (text[i] !== "{") continue;
        const close = findMatchingBrace(text, i);
        if (count++ === Number(item[1])) {
          start = i;
          end = close + 1;
          found = true;
          break;
        }
        i = close;
      }
      if (!found) break;
      rest = item[2] ?? "";
      continue;
    }
    const quoted = /^\[("(?:[^"\\]|\\.)*")\](.*)$/.exec(rest);
    if (quoted && text[start] === "{") {
      // Opaque map entry addressed by its exact key: report the key itself.
      const name = JSON.parse(quoted[1]!) as string;
      const child = scanBlockAttributes(text, start + 1, end - 1, index).find(
        (a) => a.key === name,
      );
      if (!child) {
        // Comma-separated single-line entries are not split by the attribute
        // scanner; locate the key text followed by `=` directly.
        const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const forms = [escaped(quoted[1]!)];
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
          forms.push(`(?<![A-Za-z0-9_"])${name}`);
        const found = new RegExp(`(${forms.join("|")})[ \\t]*=(?!=)`).exec(
          text.slice(start, end),
        );
        if (!found || quoted[2]) break;
        return index.range(
          start + found.index,
          start + found.index + found[1]!.length,
        );
      }
      // Opaque annotation entries and output schema keywords are reported at
      // their key; entries of other maps at the entry's value.
      if (!quoted[2] && (field[1] === "annotations" || field[1] === "outputs"))
        return child.keyRange;
      start = child.valueOffset ?? child.offset;
      end = child.endOffset;
      while (end > start && /\s/.test(text[end - 1]!)) end -= 1;
      rest = quoted[2] ?? "";
      continue;
    }
    const key = /^\.([A-Za-z][A-Za-z0-9_]*)(.*)$/.exec(rest);
    if (key && text[start] === "{") {
      const child = scanBlockAttributes(text, start + 1, end - 1, index).find(
        (a) => a.key === key[1],
      );
      if (!child) break;
      attr = child;
      start = child.valueOffset ?? child.offset;
      end = child.endOffset;
      rest = key[2] ?? "";
      continue;
    }
    break;
  }
  return index.range(start, significantEnd(text, start, end));
}

/**
 * The end of the last token in `[start, end)`: an attribute's value runs to
 * the end of its line, which may hold a comment after the value.
 */
function significantEnd(text: string, start: number, end: number): number {
  let last = start;
  let i = start;
  while (i < end) {
    const c = text[i]!;
    const comment =
      c === "#" || (c === "/" && (text[i + 1] === "/" || text[i + 1] === "*"));
    const skipped = skipTriviaLike(text, i);
    if (skipped !== i) {
      if (!comment) last = Math.min(skipped, end);
      i = skipped;
      continue;
    }
    if (!/\s/.test(c)) last = i + 1;
    i += 1;
  }
  return last > start ? last : end;
}
