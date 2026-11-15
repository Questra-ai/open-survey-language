import type { Diagnostic } from "@questra-ai/osl-core/source";
import {
  RESOURCE_KINDS,
  scanProgramBlocksFlat,
  scanUnknownResourceBlocks,
  type ScannedSourceBlock,
} from "@questra-ai/osl-core/portable";
import { hclAttributesForKind } from "./hcl-attributes.ts";

const KNOWN_KINDS = new Set(RESOURCE_KINDS.map((spec) => spec.kind));

export function structuralDiagnostics(text: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];

  for (const unknown of scanUnknownResourceBlocks(text)) {
    const labelSuffix = unknown.label ? ` "${unknown.label}"` : "";
    diagnostics.push({
      range: unknown.kindRange,
      severity: "error",
      source: "osl-hcl",
      code: "unknown-kind",
      message: `Unknown resource kind "${unknown.kind}"${labelSuffix}. Use one of: ${[...KNOWN_KINDS].join(", ")}.`,
    });
  }

  for (const block of scanProgramBlocksFlat(text)) {
    diagnostics.push(...attributeDiagnosticsForBlock(block));
  }

  return diagnostics;
}

function attributeDiagnosticsForBlock(block: ScannedSourceBlock): Diagnostic[] {
  const allowed = hclAttributesForKind(block.kind);
  const diagnostics: Diagnostic[] = [];

  for (const attr of block.attributes) {
    if (allowed.has(attr.key)) continue;
    diagnostics.push({
      range: attr.keyRange,
      severity: "error",
      source: "osl-hcl",
      code: "unknown-attribute",
      message: `Unknown attribute "${attr.key}" on ${block.kind}${block.label ? ` "${block.label}"` : ""}.`,
    });
  }

  return diagnostics;
}
