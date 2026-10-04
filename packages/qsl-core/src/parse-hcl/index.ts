/**
 * HCL → Program compiler.
 *
 * The HCL surface looks like a Terraform module: every top-level block
 * is a `Resource` (`metadata { ... }`, `ask "Q1" { ... }`, etc.).
 *
 * Authoring layering:
 *   - Expression-typed attributes are bare HCL expressions
 *     (`when = Q1.value > 18`, `expression = contains(S1, 1)`). After
 *     `@cdktf/hcl2json` they arrive as `"${...}"`-wrapped strings; the
 *     wrapper is stripped in `interp.ts`.
 *   - Content-typed attributes are quoted strings with native HCL
 *     template slots (`prompt = "Hello, ${Q1.value}!"`). hcl2json
 *     preserves the template verbatim — no escaping required.
 *   - Page relationships use native HCL names (`page = Intro.id`) and lower
 *     to explicit typed references checked against top-level declarations.
 */
import type { Program } from "../resources/index.ts";
import { assembleProgram } from "./assemble.ts";
import {
  escapeHtmlAttributeQuotes,
  isComputeRootWhenCompileError,
  isUnescapedContentQuoteError,
  stripComputeRootWhen,
} from "./repair.ts";
import { scanTopLevelBlocks, type ScannedBlock } from "./scanner.ts";

export {
  findMatchingBrace,
  scanProgramSource,
  scanProgramBlocksFlat,
  scanTopLevelBlocks,
  scanUnknownResourceBlocks,
  type ScannedAttribute,
  type ScannedBlock,
  type ScannedSourceBlock,
  type ScannedUnknownBlock,
} from "./scanner.ts";
export {
  formatSourcePath,
  formatProgramPathReferences,
  localizeVerifierFinding,
} from "./source-path.ts";

export async function compileHcl(
  hcl: string,
  parser: import("../portable.ts").HclParser,
): Promise<{ program?: Program; error?: string; parsedTree?: unknown }> {
  let clean = hcl.trim();
  const fence = clean.match(/^```[^\r\n]*\r?\n([\s\S]*?)\r?\n```\s*$/);
  if (fence && fence[1]) clean = fence[1];

  const primary = await compileHclSource(clean, parser);
  if (primary.program) return primary;

  if (isComputeRootWhenCompileError(primary.error)) {
    const repaired = stripComputeRootWhen(clean);
    if (repaired !== clean) {
      const retry = await compileHclSource(repaired, parser);
      if (retry.program) return retry;
    }
  }

  if (isUnescapedContentQuoteError(primary.error)) {
    const repaired = escapeHtmlAttributeQuotes(clean);
    if (repaired !== clean) {
      const retry = await compileHclSource(repaired, parser);
      if (retry.program) return retry;
    }
  }

  return primary;
}

async function compileHclSource(
  clean: string,
  parser: import("../portable.ts").HclParser,
): Promise<{ program?: Program; error?: string; parsedTree?: unknown }> {
  let tree: Record<string, unknown>;
  try {
    tree = (await parser("survey.qsl", clean)) as Record<string, unknown>;
  } catch (e) {
    return {
      error: `HCL parse error: ${e instanceof Error ? e.message : String(e)}`,
    };
  }

  let blockOrder: ReadonlyArray<ScannedBlock>;
  try {
    blockOrder = scanTopLevelBlocks(clean);
  } catch (e) {
    return {
      error: `HCL source scan error: ${e instanceof Error ? e.message : String(e)}`,
      parsedTree: tree,
    };
  }

  try {
    const program = assembleProgram(blockOrder, tree, clean);
    return { program, parsedTree: tree };
  } catch (e) {
    return {
      error: `HCL compile error: ${e instanceof Error ? e.message : String(e)}`,
      parsedTree: tree,
    };
  }
}
