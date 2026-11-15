export * from "./portable.ts";
import { compileHcl as portableCompile } from "./parse-hcl.ts";
import type { HclParser } from "./portable.ts";
/** The pinned Node HCL parser (Go/WASM), loaded on first use. */
export const parseHcl: HclParser = async (filename, source) =>
  (await import("@cdktf/hcl2json")).parse(filename, source);
export async function compileHcl(source: string, parser?: HclParser) {
  return portableCompile(source, parser ?? parseHcl);
}
