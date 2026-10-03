import { scanProgramSource, scanTopLevelBlocks } from "./scanner.ts";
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
 * Map an internal verifier path (`program[1].when`, …) to a Questra source path
 * (`oneOf["A1"].when`, …) and an optional 1-based source line.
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
      if (sourceBlock.kind === "forEach" || sourceBlock.kind === "group") {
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
