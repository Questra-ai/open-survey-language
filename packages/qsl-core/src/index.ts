// Desktop/Node convenience facade. The portable compiler requires an injected parser.
import { analyze as analyzePortable, type HclParser } from "./compiler";
import { analyzeAuthoring as analyzeAuthoringPortable } from "./authoring";
export * from "./compiler";
export async function analyze(source: string, parser?: HclParser) {
  return analyzePortable(
    source,
    parser ?? (await import("@cdktf/hcl2json")).parse,
  );
}
export async function analyzeAuthoring(source: string, parser?: HclParser) {
  return analyzeAuthoringPortable(
    source,
    parser ?? (await import("@cdktf/hcl2json")).parse,
  );
}

import { analyzeExecutable as executablePortable } from "./executable";
export async function analyzeExecutable(source: string, parser?: HclParser) {
  return executablePortable(
    source,
    parser ?? (await import("@cdktf/hcl2json")).parse,
  );
}
