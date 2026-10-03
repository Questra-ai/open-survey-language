export * from "./portable.ts";
import { compileHcl as portableCompile } from "./parse-hcl.ts";
import type { HclParser } from "./portable.ts";
export async function compileHcl(source: string, parser?: HclParser) {
  return portableCompile(
    source,
    parser ?? (await import("@cdktf/hcl2json")).parse,
  );
}
