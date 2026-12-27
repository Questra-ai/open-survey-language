/**
 * HCL → Program compiler.
 *
 * The HCL surface looks like a Terraform module: every top-level block
 * is a `Resource` (`metadata { ... }`, `radio "Q1" { ... }`, etc.).
 *
 * Authoring layering:
 *   - Expression-typed attributes are bare HCL expressions
 *     (`when = Q1.value > 18`, `expression = contains(S1.value, 1)`). After
 *     `@cdktf/hcl2json` they arrive as `"${...}"`-wrapped strings; the
 *     wrapper is stripped in `interp.ts`.
 *   - Content-typed attributes are quoted strings with native HCL
 *     template slots (`prompt = "Hello, ${Q1.value}!"`). hcl2json
 *     preserves the template verbatim — no escaping required.
 *   - `page`, `group` and `forEach` nest their elements as blocks; the
 *     scanner recovers their order and the assembler builds each body.
 */
import type { Program } from "../resources/index.ts";
import { assembleProgram } from "./assemble.ts";
import { scanTopLevelBlocks, type ScannedBlock } from "./scanner.ts";
import { holdSigns } from "../shared/template-source.ts";

export {
  findMatchingBrace,
  scanProgramSource,
  scanQuotaCells,
  skipTriviaLike,
  skipTemplateExpression,
  scanProgramBlocksFlat,
  scanTopLevelAttributes,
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
  return compileHclSource(hcl.trim(), parser);
}

/**
 * The parser's tree, with every sign in text where the author wrote it. A
 * source the parser refuses is read again as written, for its own message.
 */
async function parseTree(
  clean: string,
  parser: import("../portable.ts").HclParser,
): Promise<Record<string, unknown>> {
  const held = holdSigns(clean);
  if (held) {
    try {
      const tree = await parser("survey.osl", held.source);
      return held.restore(tree) as Record<string, unknown>;
    } catch {
      // Reported below, from the source as written.
    }
  }
  return (await parser("survey.osl", clean)) as Record<string, unknown>;
}

async function compileHclSource(
  clean: string,
  parser: import("../portable.ts").HclParser,
): Promise<{ program?: Program; error?: string; parsedTree?: unknown }> {
  let tree: Record<string, unknown>;
  try {
    tree = await parseTree(clean, parser);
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
